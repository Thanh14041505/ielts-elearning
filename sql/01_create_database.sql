-- =====================================================================
-- 01_create_database.sql
-- Tạo database cho hệ thống E-learning IELTS.
-- Yêu cầu: MySQL 8.0+ (dùng kiểu JSON, CHECK constraint). Đã kiểm chứng trên MySQL 8.0.46.
-- Chạy đầu tiên: mysql -u root -p < sql/01_create_database.sql
-- Nếu đổi tên database, nhớ sửa đồng thời 02, 03, backend/.env và README.
-- =====================================================================

-- utf8mb4 để lưu đầy đủ tiếng Việt và emoji. utf8mb4_unicode_ci là collation phổ biến, không phụ thuộc
-- collation riêng của MySQL 8; so sánh không phân biệt hoa/thường và dấu (tìm "nguyen" khớp "Nguyễn").
CREATE DATABASE IF NOT EXISTS ielts_elearning
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
