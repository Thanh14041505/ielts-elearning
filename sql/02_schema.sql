-- =====================================================================
-- 02_schema.sql
-- Toàn bộ bảng, khóa ngoại, index theo thứ tự phụ thuộc.
-- Chạy sau 01: mysql -u root -p < sql/02_schema.sql
-- Đã gộp có chọn lọc các cải tiến từ bản schema do ChatGPT soạn (xem docs/SQL_REVIEW.md).
-- Quy ước: bảng số nhiều snake_case; khóa chính <entity>_id; thời gian lưu UTC.
-- Chính sách xóa: các bảng có lịch sử (lớp, câu hỏi, attempt...) dùng cột status
-- (archive) và FK mặc định RESTRICT để KHÔNG vô tình xóa mất lịch sử thi.
-- =====================================================================
USE ielts_elearning;

-- ---------------------------------------------------------------------
-- 1. DANH TÍNH & PHIÊN ĐĂNG NHẬP
-- ---------------------------------------------------------------------
CREATE TABLE roles (
  role_id     TINYINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code        VARCHAR(20)  NOT NULL,            -- admin | manager | teacher | student
  name        VARCHAR(60)  NOT NULL,
  description VARCHAR(255) NULL,
  PRIMARY KEY (role_id),
  UNIQUE KEY uq_roles_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE users (
  user_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  role_id        TINYINT UNSIGNED NOT NULL,
  email          VARCHAR(254) NOT NULL,
  password_hash  VARCHAR(255) NOT NULL,         -- chỉ lưu hash bcrypt, không bao giờ lưu mật khẩu thô
  full_name      VARCHAR(150) NOT NULL,
  phone          VARCHAR(30)  NULL,
  -- locked: bị khóa, không tạo được phiên mới; archived: ẩn nhưng giữ lịch sử
  status         ENUM('active','locked','archived') NOT NULL DEFAULT 'active',
  last_login_at  DATETIME NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  date_of_birth  DATE NULL DEFAULT NULL,
  place_of_birth VARCHAR(200) NULL DEFAULT NULL,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_role_status (role_id, status),
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles (role_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Refresh token lưu dạng HASH (SHA-256 hex). Nếu DB bị lộ, kẻ tấn công không dùng được token.
CREATE TABLE refresh_tokens (
  token_id     BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      BIGINT UNSIGNED NOT NULL,
  token_hash   CHAR(64) NOT NULL,
  expires_at   DATETIME NOT NULL,
  revoked_at   DATETIME NULL,                   -- đăng xuất hoặc đã xoay vòng (rotation)
  replaced_by  BIGINT UNSIGNED NULL,            -- token mới thay thế khi rotate, dùng để phát hiện tái sử dụng
  user_agent   VARCHAR(255) NULL,
  ip_address   VARCHAR(45) NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (token_id),
  UNIQUE KEY uq_refresh_token_hash (token_hash),
  KEY idx_refresh_user (user_id, revoked_at),
  CONSTRAINT fk_refresh_user FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Nhật ký đăng nhập (AUTH-05). Không lưu mật khẩu/token.
CREATE TABLE login_events (
  event_id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id          BIGINT UNSIGNED NULL,        -- NULL khi email không tồn tại
  email_attempted  VARCHAR(254) NOT NULL,
  success          TINYINT(1) NOT NULL,
  failure_reason   VARCHAR(60) NULL,
  ip_address       VARCHAR(45) NULL,
  user_agent       VARCHAR(255) NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (event_id),
  KEY idx_login_events_user (user_id, created_at),
  KEY idx_login_events_email (email_attempted, created_at),
  CONSTRAINT fk_login_events_user FOREIGN KEY (user_id) REFERENCES users (user_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 2. TỆP (metadata trong MySQL, nhị phân nằm ở storage)
-- ---------------------------------------------------------------------
CREATE TABLE files (
  file_id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  storage_driver ENUM('local','object') NOT NULL DEFAULT 'local',  -- để sau này chuyển sang object storage
  storage_key    VARCHAR(255) NOT NULL,         -- tên do hệ thống sinh, KHÔNG dùng tên client gửi
  original_name  VARCHAR(255) NOT NULL,         -- chỉ để hiển thị
  mime_type      VARCHAR(120) NOT NULL,         -- MIME thực tế đã kiểm tra, không tin client
  extension      VARCHAR(20) NULL,
  size_bytes     BIGINT UNSIGNED NOT NULL,
  sha256         CHAR(64) NULL,                 -- phát hiện trùng / kiểm tra toàn vẹn
  purpose        ENUM('lesson_resource','listening_audio','submission','feedback','import','other') NOT NULL DEFAULT 'other',
  -- private: chỉ người tải lên + staff có quyền; class: thành viên lớp liên quan; public: ai đã đăng nhập
  access_level   ENUM('private','class','public') NOT NULL DEFAULT 'private',
  status         ENUM('ready','quarantined','deleted') NOT NULL DEFAULT 'ready',
  uploaded_by    BIGINT UNSIGNED NOT NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (file_id),
  UNIQUE KEY uq_files_storage_key (storage_key),
  KEY idx_files_uploader (uploaded_by, purpose),
  CONSTRAINT fk_files_uploader FOREIGN KEY (uploaded_by) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 3. KHÓA HỌC / LỚP / BÀI HỌC
-- ---------------------------------------------------------------------
CREATE TABLE courses (
  course_id    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code         VARCHAR(40)  NOT NULL,
  title        VARCHAR(200) NOT NULL,
  description  TEXT NULL,
  level_label  VARCHAR(80) NULL,                -- ví dụ "Band 5.5 - 6.5"
  status       ENUM('draft','published','archived') NOT NULL DEFAULT 'draft',
  published_at DATETIME NULL,
  created_by   BIGINT UNSIGNED NOT NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (course_id),
  UNIQUE KEY uq_courses_code (code),
  KEY idx_courses_status (status),
  CONSTRAINT fk_courses_creator FOREIGN KEY (created_by) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Course và Class tách biệt: một Course có nhiều lớp (cohort).
CREATE TABLE classes (
  class_id       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id      BIGINT UNSIGNED NOT NULL,
  code           VARCHAR(40)  NOT NULL,
  name           VARCHAR(200) NOT NULL,
  description    TEXT NULL,
  schedule_text  VARCHAR(500) NULL,
  start_date     DATE NULL,
  end_date       DATE NULL,
  capacity       SMALLINT UNSIGNED NULL,
  status         ENUM('planned','active','completed','archived') NOT NULL DEFAULT 'planned',
  created_by     BIGINT UNSIGNED NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (class_id),
  UNIQUE KEY uq_classes_code (code),
  KEY idx_classes_course (course_id, status),
  CONSTRAINT fk_classes_course FOREIGN KEY (course_id) REFERENCES courses (course_id),
  CONSTRAINT fk_classes_creator FOREIGN KEY (created_by) REFERENCES users (user_id) ON DELETE SET NULL,
  CONSTRAINT chk_classes_dates CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Giáo viên được phân công vào lớp: nền tảng cho kiểm tra quyền ở mức tài nguyên.
CREATE TABLE class_teachers (
  class_id     BIGINT UNSIGNED NOT NULL,
  user_id      BIGINT UNSIGNED NOT NULL,
  assigned_by  BIGINT UNSIGNED NULL,
  assigned_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (class_id, user_id),
  KEY idx_class_teachers_user (user_id),
  CONSTRAINT fk_ct_class FOREIGN KEY (class_id) REFERENCES classes (class_id),
  CONSTRAINT fk_ct_user  FOREIGN KEY (user_id)  REFERENCES users (user_id),
  CONSTRAINT fk_ct_assigner FOREIGN KEY (assigned_by) REFERENCES users (user_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE class_enrollments (
  enrollment_id  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id       BIGINT UNSIGNED NOT NULL,
  student_id     BIGINT UNSIGNED NOT NULL,
  enrolled_by    BIGINT UNSIGNED NULL,
  status         ENUM('active','withdrawn','completed') NOT NULL DEFAULT 'active',
  enrolled_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at   DATETIME NULL,
  PRIMARY KEY (enrollment_id),
  UNIQUE KEY uq_enroll_class_student (class_id, student_id),   -- một học viên chỉ ghi danh một lần/lớp
  KEY idx_enroll_student (student_id, status),
  CONSTRAINT fk_enroll_class   FOREIGN KEY (class_id)   REFERENCES classes (class_id),
  CONSTRAINT fk_enroll_student FOREIGN KEY (student_id) REFERENCES users (user_id),
  CONSTRAINT fk_enroll_by      FOREIGN KEY (enrolled_by) REFERENCES users (user_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE lessons (
  lesson_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id   BIGINT UNSIGNED NOT NULL,
  title       VARCHAR(200) NOT NULL,
  description TEXT NULL,
  content     MEDIUMTEXT NULL,
  position    INT UNSIGNED NOT NULL DEFAULT 0,
  estimated_minutes SMALLINT UNSIGNED NULL,
  status      ENUM('draft','published','archived') NOT NULL DEFAULT 'draft',
  created_by  BIGINT UNSIGNED NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (lesson_id),
  KEY idx_lessons_course (course_id, status, position),
  CONSTRAINT fk_lessons_course  FOREIGN KEY (course_id)  REFERENCES courses (course_id),
  CONSTRAINT fk_lessons_creator FOREIGN KEY (created_by) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE lesson_resources (
  resource_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  lesson_id     BIGINT UNSIGNED NOT NULL,
  resource_type ENUM('video','audio','document','link') NOT NULL,
  title         VARCHAR(200) NOT NULL,
  file_id       BIGINT UNSIGNED NULL,           -- dùng cho tài nguyên là tệp
  external_url  VARCHAR(500) NULL,              -- dùng cho link ngoài
  position      INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (resource_id),
  KEY idx_resources_lesson (lesson_id, position),
  CONSTRAINT fk_resources_lesson FOREIGN KEY (lesson_id) REFERENCES lessons (lesson_id) ON DELETE CASCADE,
  CONSTRAINT fk_resources_file   FOREIGN KEY (file_id)   REFERENCES files (file_id),
  -- Phải có đúng một nguồn: tệp HOẶC URL.
  CONSTRAINT chk_resources_source CHECK ((file_id IS NOT NULL) <> (external_url IS NOT NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Tiến độ theo ghi danh (enrollment) để biết chính xác học viên học trong lớp nào.
CREATE TABLE lesson_progress (
  progress_id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  enrollment_id          BIGINT UNSIGNED NOT NULL,
  lesson_id              BIGINT UNSIGNED NOT NULL,
  status                 ENUM('not_started','in_progress','completed') NOT NULL DEFAULT 'not_started',
  last_position_seconds  INT UNSIGNED NOT NULL DEFAULT 0,  -- vị trí video gần nhất
  started_at             DATETIME NULL,
  completed_at           DATETIME NULL,
  updated_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (progress_id),
  UNIQUE KEY uq_progress_enroll_lesson (enrollment_id, lesson_id),
  KEY idx_progress_lesson (lesson_id, status),
  CONSTRAINT fk_progress_enroll FOREIGN KEY (enrollment_id) REFERENCES class_enrollments (enrollment_id),
  CONSTRAINT fk_progress_lesson FOREIGN KEY (lesson_id)     REFERENCES lessons (lesson_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 4. NGÂN HÀNG CÂU HỎI
-- ---------------------------------------------------------------------
CREATE TABLE skills (
  skill_id  TINYINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code      VARCHAR(20) NOT NULL,               -- listening | reading | writing | speaking
  name      VARCHAR(60) NOT NULL,
  description VARCHAR(255) NULL,
  sort_order  TINYINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (skill_id),
  UNIQUE KEY uq_skills_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE topics (
  topic_id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug        VARCHAR(120) NOT NULL,            -- định danh ổn định, dùng khi import Excel
  name        VARCHAR(120) NOT NULL,
  description VARCHAR(500) NULL,
  status      ENUM('active','archived') NOT NULL DEFAULT 'active',
  PRIMARY KEY (topic_id),
  UNIQUE KEY uq_topics_slug (slug),
  UNIQUE KEY uq_topics_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Nhóm câu hỏi dùng chung đoạn đọc / audio / hướng dẫn (QB-03).
CREATE TABLE question_groups (
  group_id       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  skill_id       TINYINT UNSIGNED NOT NULL,
  topic_id       INT UNSIGNED NULL,
  title          VARCHAR(200) NOT NULL,
  passage_text   MEDIUMTEXT NULL,
  instructions   TEXT NULL,
  audio_file_id  BIGINT UNSIGNED NULL,          -- file nghe cho Listening
  external_id    VARCHAR(120) NULL,             -- mã ổn định từ nguồn import (JSON/Excel) để import lại không tạo trùng
  status         ENUM('draft','published','archived') NOT NULL DEFAULT 'draft',
  created_by     BIGINT UNSIGNED NOT NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (group_id),
  UNIQUE KEY uq_qgroups_external (external_id),
  KEY idx_qgroups_filter (skill_id, topic_id, status),
  CONSTRAINT fk_qgroups_skill   FOREIGN KEY (skill_id)      REFERENCES skills (skill_id),
  CONSTRAINT fk_qgroups_topic   FOREIGN KEY (topic_id)      REFERENCES topics (topic_id),
  CONSTRAINT fk_qgroups_audio   FOREIGN KEY (audio_file_id) REFERENCES files (file_id),
  CONSTRAINT fk_qgroups_creator FOREIGN KEY (created_by)    REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- content_json / answer_key_json / rubric_json được backend validate theo question_type.
-- answer_key_json và rubric_json là DỮ LIỆU NỘI BỘ: không bao giờ trả cho Student trước khi được phép.
CREATE TABLE questions (
  question_id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  skill_id         TINYINT UNSIGNED NOT NULL,
  topic_id         INT UNSIGNED NULL,
  group_id         BIGINT UNSIGNED NULL,
  group_position   SMALLINT UNSIGNED NULL,      -- số thứ tự câu trong nhóm (câu 1..10 của một đoạn đọc)
  external_id      VARCHAR(120) NULL,           -- mã ổn định từ nguồn import; NULL với câu tạo tay
  question_type    ENUM('multiple_choice','fill_blank','true_false_not_given','matching','short_answer','essay','file_submission','multiple_select') NOT NULL,
  difficulty       ENUM('easy','medium','hard') NOT NULL DEFAULT 'medium',
  content_json     JSON NOT NULL,
  answer_key_json  JSON NULL,                   -- NULL với essay/file_submission (chấm tay)
  rubric_json      JSON NULL,
  explanation      TEXT NULL,
  points           DECIMAL(6,2) NOT NULL DEFAULT 1.00,
  status           ENUM('draft','published','archived') NOT NULL DEFAULT 'draft',
  created_by       BIGINT UNSIGNED NOT NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (question_id),
  UNIQUE KEY uq_questions_external (external_id),
  KEY idx_questions_filter (skill_id, topic_id, difficulty, question_type, status),
  KEY idx_questions_group (group_id, group_position),
  CONSTRAINT fk_questions_skill   FOREIGN KEY (skill_id)   REFERENCES skills (skill_id),
  CONSTRAINT fk_questions_topic   FOREIGN KEY (topic_id)   REFERENCES topics (topic_id),
  CONSTRAINT fk_questions_group   FOREIGN KEY (group_id)   REFERENCES question_groups (group_id),
  CONSTRAINT fk_questions_creator FOREIGN KEY (created_by) REFERENCES users (user_id),
  CONSTRAINT chk_questions_points CHECK (points >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 5. ĐỀ / HOẠT ĐỘNG ĐÁNH GIÁ
-- ---------------------------------------------------------------------
CREATE TABLE assessments (
  assessment_id       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id            BIGINT UNSIGNED NULL,     -- NULL chỉ hợp lệ khi is_public_practice = 1
  title               VARCHAR(200) NOT NULL,
  description         TEXT NULL,
  assessment_type     ENUM('practice','assignment','mock_test') NOT NULL,
  instructions        TEXT NULL,
  time_limit_minutes  SMALLINT UNSIGNED NULL,   -- NULL = không giới hạn thời gian
  opens_at            DATETIME NULL,
  closes_at           DATETIME NULL,
  max_attempts        TINYINT UNSIGNED NOT NULL DEFAULT 1,
  -- Chính sách công bố kết quả / đáp án (ASSESS-05, GRADE-04)
  release_policy      ENUM('after_submit','after_grading','after_close','manual') NOT NULL DEFAULT 'after_grading',
  results_released    TINYINT(1) NOT NULL DEFAULT 0,  -- dùng cho chế độ 'manual'
  randomize_questions TINYINT(1) NOT NULL DEFAULT 0,
  shuffle_options     TINYINT(1) NOT NULL DEFAULT 0,
  selection_criteria_json JSON NULL,            -- tiêu chí (kỹ năng, chủ đề, độ khó, số lượng) khi tạo đề tự động (ASSESS-03)
  is_public_practice  TINYINT(1) NOT NULL DEFAULT 0,
  status              ENUM('draft','published','archived') NOT NULL DEFAULT 'draft',
  published_at        DATETIME NULL,
  created_by          BIGINT UNSIGNED NOT NULL,
  created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (assessment_id),
  KEY idx_assess_class (class_id, status),
  KEY idx_assess_window (status, opens_at, closes_at),
  CONSTRAINT fk_assess_class   FOREIGN KEY (class_id)   REFERENCES classes (class_id),
  CONSTRAINT fk_assess_creator FOREIGN KEY (created_by) REFERENCES users (user_id),
  CONSTRAINT chk_assess_window CHECK (closes_at IS NULL OR opens_at IS NULL OR closes_at > opens_at),
  CONSTRAINT chk_assess_attempts CHECK (max_attempts >= 1),
  CONSTRAINT chk_assess_scope CHECK (class_id IS NOT NULL OR is_public_practice = 1)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE assessment_sections (
  section_id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  assessment_id       BIGINT UNSIGNED NOT NULL,
  skill_id            TINYINT UNSIGNED NOT NULL,
  title               VARCHAR(200) NOT NULL,
  instructions        TEXT NULL,
  position            INT UNSIGNED NOT NULL DEFAULT 0,
  time_limit_minutes  SMALLINT UNSIGNED NULL,
  PRIMARY KEY (section_id),
  KEY idx_sections_assessment (assessment_id, position),
  CONSTRAINT fk_sections_assessment FOREIGN KEY (assessment_id) REFERENCES assessments (assessment_id) ON DELETE CASCADE,
  CONSTRAINT fk_sections_skill      FOREIGN KEY (skill_id)      REFERENCES skills (skill_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- SNAPSHOT: khi publish, sao chép nội dung/đáp án/rubric/điểm vào đây.
-- question_id chỉ là tham chiếu nguồn (có thể NULL nếu câu gốc bị xóa); bài thi KHÔNG đọc lại bảng questions.
CREATE TABLE assessment_questions (
  assessment_question_id    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  assessment_id             BIGINT UNSIGNED NOT NULL,
  section_id                BIGINT UNSIGNED NOT NULL,
  question_id               BIGINT UNSIGNED NULL,
  position                  INT UNSIGNED NOT NULL DEFAULT 0,
  question_type             ENUM('multiple_choice','fill_blank','true_false_not_given','matching','short_answer','essay','file_submission','multiple_select') NOT NULL,
  points                    DECIMAL(6,2) NOT NULL DEFAULT 1.00,
  content_snapshot_json     JSON NULL,          -- NULL khi còn draft, điền lúc publish
  answer_key_snapshot_json  JSON NULL,
  rubric_snapshot_json      JSON NULL,
  group_snapshot_json       JSON NULL,          -- đoạn đọc / hướng dẫn / audio của nhóm câu hỏi
  explanation_snapshot      TEXT NULL,
  PRIMARY KEY (assessment_question_id),
  UNIQUE KEY uq_aq_section_position (section_id, position),
  KEY idx_aq_assessment (assessment_id),
  KEY idx_aq_source (question_id),
  CONSTRAINT fk_aq_assessment FOREIGN KEY (assessment_id) REFERENCES assessments (assessment_id) ON DELETE CASCADE,
  CONSTRAINT fk_aq_section    FOREIGN KEY (section_id)    REFERENCES assessment_sections (section_id) ON DELETE CASCADE,
  CONSTRAINT fk_aq_question   FOREIGN KEY (question_id)   REFERENCES questions (question_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 6. LƯỢT LÀM BÀI & CHẤM ĐIỂM
-- ---------------------------------------------------------------------
CREATE TABLE assessment_attempts (
  attempt_id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  assessment_id         BIGINT UNSIGNED NOT NULL,
  student_id            BIGINT UNSIGNED NOT NULL,
  attempt_no            TINYINT UNSIGNED NOT NULL,
  status                ENUM('in_progress','submitted','auto_submitted','graded') NOT NULL DEFAULT 'in_progress',
  -- Các mốc thời gian do SERVER quyết định; frontend chỉ hiển thị đếm ngược.
  started_at            DATETIME NOT NULL,
  deadline_at           DATETIME NULL,          -- NULL nếu đề không giới hạn thời gian
  -- Hạt giống trộn thứ tự câu/lựa chọn, SERVER sinh một lần lúc bắt đầu lượt (M7). Cùng seed + cùng snapshot => cùng thứ tự,
  -- nên học viên tải lại trang vẫn thấy đúng thứ tự cũ. Không bao giờ đổi sau khi tạo lượt.
  shuffle_seed          INT UNSIGNED NOT NULL,
  submitted_at          DATETIME NULL,
  time_spent_seconds    INT UNSIGNED NULL,
  objective_score       DECIMAL(7,2) NULL,      -- phần tự chấm
  teacher_score         DECIMAL(7,2) NULL,      -- phần giáo viên chấm
  total_score           DECIMAL(7,2) NULL,
  max_score             DECIMAL(7,2) NULL,
  overall_feedback      TEXT NULL,
  graded_by             BIGINT UNSIGNED NULL,
  graded_at             DATETIME NULL,
  grading_status        ENUM('not_required','pending','partial','completed') NOT NULL DEFAULT 'not_required',
  created_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  -- Cột sinh tự động: = 1 khi đang làm dở, NULL khi đã chốt. UNIQUE bỏ qua NULL, nên khóa bên dưới đảm bảo ở tầng DB
  -- mỗi học viên chỉ có TỐI ĐA MỘT lượt in_progress cho mỗi đề (ATTEMPT-05), kể cả khi hai request bắt đầu chạy đồng thời.
  open_flag             TINYINT GENERATED ALWAYS AS (IF(status = 'in_progress', 1, NULL)) STORED,
  PRIMARY KEY (attempt_id),
  -- Chặn tạo attempt trùng khi client retry hoặc bấm 2 lần (ATTEMPT-05).
  UNIQUE KEY uq_attempt_no (assessment_id, student_id, attempt_no),
  UNIQUE KEY uq_attempt_one_open (assessment_id, student_id, open_flag),
  KEY idx_attempts_student (student_id, status),
  KEY idx_attempts_deadline (status, deadline_at),       -- quét các attempt hết hạn chưa được finalize
  KEY idx_attempts_grading (assessment_id, grading_status),
  CONSTRAINT fk_attempts_assessment FOREIGN KEY (assessment_id) REFERENCES assessments (assessment_id),
  CONSTRAINT fk_attempts_student    FOREIGN KEY (student_id)    REFERENCES users (user_id),
  CONSTRAINT fk_attempts_grader     FOREIGN KEY (graded_by)     REFERENCES users (user_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE attempt_answers (
  answer_id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  attempt_id              BIGINT UNSIGNED NOT NULL,
  assessment_question_id  BIGINT UNSIGNED NOT NULL,
  answer_json             JSON NULL,
  is_correct              TINYINT(1) NULL,      -- chỉ có với câu tự chấm
  auto_score              DECIMAL(6,2) NULL,
  manual_score            DECIMAL(6,2) NULL,
  final_score             DECIMAL(6,2) NULL,
  feedback                TEXT NULL,
  rubric_scores_json      JSON NULL,
  grading_status          ENUM('not_required','pending','graded') NOT NULL DEFAULT 'not_required',
  graded_by               BIGINT UNSIGNED NULL,
  graded_at               DATETIME NULL,
  saved_at                DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (answer_id),
  -- Một câu một dòng cho mỗi attempt => autosave dùng upsert, retry an toàn.
  UNIQUE KEY uq_answer_attempt_question (attempt_id, assessment_question_id),
  KEY idx_answers_grading (grading_status, graded_by),
  CONSTRAINT fk_answers_attempt  FOREIGN KEY (attempt_id) REFERENCES assessment_attempts (attempt_id) ON DELETE CASCADE,
  CONSTRAINT fk_answers_aq       FOREIGN KEY (assessment_question_id) REFERENCES assessment_questions (assessment_question_id),
  CONSTRAINT fk_answers_grader   FOREIGN KEY (graded_by) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE attempt_files (
  attempt_file_id  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  answer_id        BIGINT UNSIGNED NOT NULL,
  file_id          BIGINT UNSIGNED NOT NULL,
  kind             ENUM('submission','feedback') NOT NULL DEFAULT 'submission',  -- feedback = tệp giáo viên đính kèm
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  -- Cột sinh tự động: = file_id khi là bài nộp (submission), NULL khi là tệp nhận xét. UNIQUE bỏ qua NULL, nên khóa bên dưới đảm bảo ở tầng DB
  -- MỘT tệp bài nộp chỉ thuộc MỘT câu trả lời (không dùng lại một bản ghi âm cho nhiều câu/lượt), trong khi một tệp nhận xét vẫn
  -- được đính kèm cho nhiều câu (giáo viên có thể dùng chung một tài liệu nhận xét). Ứng dụng đã kiểm tra trước; đây là chốt chặn cuối (M9c).
  submission_file_id BIGINT UNSIGNED GENERATED ALWAYS AS (IF(kind = 'submission', file_id, NULL)) STORED,
  PRIMARY KEY (attempt_file_id),
  UNIQUE KEY uq_attempt_file (answer_id, file_id),
  UNIQUE KEY uq_attempt_file_submission_once (submission_file_id),
  CONSTRAINT fk_af_answer FOREIGN KEY (answer_id) REFERENCES attempt_answers (answer_id) ON DELETE CASCADE,
  CONSTRAINT fk_af_file   FOREIGN KEY (file_id)   REFERENCES files (file_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------
-- 7. THẢO LUẬN, IMPORT, AUDIT, CẤU HÌNH
-- ---------------------------------------------------------------------
CREATE TABLE discussion_threads (
  thread_id   BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  class_id    BIGINT UNSIGNED NOT NULL,
  author_id   BIGINT UNSIGNED NOT NULL,
  title       VARCHAR(200) NOT NULL,
  body        TEXT NOT NULL,
  status      ENUM('open','closed','hidden') NOT NULL DEFAULT 'open',
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (thread_id),
  KEY idx_threads_class (class_id, status, created_at),
  CONSTRAINT fk_threads_class  FOREIGN KEY (class_id)  REFERENCES classes (class_id),
  CONSTRAINT fk_threads_author FOREIGN KEY (author_id) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE discussion_replies (
  reply_id    BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  thread_id   BIGINT UNSIGNED NOT NULL,
  author_id   BIGINT UNSIGNED NOT NULL,
  body        TEXT NOT NULL,
  status      ENUM('visible','hidden') NOT NULL DEFAULT 'visible',
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (reply_id),
  KEY idx_replies_thread (thread_id, created_at),
  CONSTRAINT fk_replies_thread FOREIGN KEY (thread_id) REFERENCES discussion_threads (thread_id) ON DELETE CASCADE,
  CONSTRAINT fk_replies_author FOREIGN KEY (author_id) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE import_jobs (
  job_id             BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  job_type           ENUM('questions','students') NOT NULL,
  file_id            BIGINT UNSIGNED NULL,
  status             ENUM('validating','failed','completed') NOT NULL,
  total_rows         INT UNSIGNED NOT NULL DEFAULT 0,
  success_rows       INT UNSIGNED NOT NULL DEFAULT 0,
  error_report_json  JSON NULL,                 -- danh sách lỗi theo dòng
  created_by         BIGINT UNSIGNED NOT NULL,
  created_at         DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (job_id),
  KEY idx_import_creator (created_by, created_at),
  CONSTRAINT fk_import_file    FOREIGN KEY (file_id)    REFERENCES files (file_id),
  CONSTRAINT fk_import_creator FOREIGN KEY (created_by) REFERENCES users (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Audit cho thao tác nhạy cảm: đổi role, khóa user, publish đề, chấm lại điểm...
CREATE TABLE audit_logs (
  audit_id      BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  actor_id      BIGINT UNSIGNED NULL,
  action        VARCHAR(80) NOT NULL,
  entity_type   VARCHAR(60) NOT NULL,
  entity_id     BIGINT UNSIGNED NULL,
  details_json  JSON NULL,                      -- tuyệt đối không ghi mật khẩu/token/đáp án
  request_id    VARCHAR(64) NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (audit_id),
  KEY idx_audit_entity (entity_type, entity_id),
  KEY idx_audit_actor (actor_id, created_at),
  CONSTRAINT fk_audit_actor FOREIGN KEY (actor_id) REFERENCES users (user_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE system_settings (
  setting_key    VARCHAR(150) NOT NULL,
  value_json     JSON NOT NULL,                 -- giá trị có kiểu (số, boolean, chuỗi) thay vì toàn chuỗi
  description    VARCHAR(500) NULL,
  updated_by     BIGINT UNSIGNED NULL,
  updated_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (setting_key),
  CONSTRAINT fk_settings_updater FOREIGN KEY (updated_by) REFERENCES users (user_id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
