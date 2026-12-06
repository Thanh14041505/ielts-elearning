-- =====================================================================
-- MIGRATION M9d: thêm dạng câu hỏi `multiple_select` (trắc nghiệm chọn nhiều đáp án)
-- =====================================================================
-- Khi nào chạy: CHỈ khi bạn đã có database với dữ liệu thật và KHÔNG muốn dựng lại từ sql/02_schema.sql
-- (database mới dựng từ sql/02_schema.sql sau M9d đã có sẵn giá trị này, không cần file này).
-- An toàn: chỉ MỞ RỘNG danh sách giá trị ENUM (thêm cuối), dữ liệu cũ giữ nguyên; chạy lại nhiều lần không gây hại.
-- Cách chạy:  mysql -u root -p --default-character-set=utf8mb4 ielts_elearning < sql/04_migration_m9d_multiple_select.sql
-- (Windows/PowerShell:  mysql -u root -p --default-character-set=utf8mb4 -e "source sql/04_migration_m9d_multiple_select.sql" ielts_elearning)
USE ielts_elearning;

ALTER TABLE questions
  MODIFY COLUMN question_type ENUM('multiple_choice','fill_blank','true_false_not_given','matching','short_answer','essay','file_submission','multiple_select') NOT NULL;

ALTER TABLE assessment_questions
  MODIFY COLUMN question_type ENUM('multiple_choice','fill_blank','true_false_not_given','matching','short_answer','essay','file_submission','multiple_select') NOT NULL;
