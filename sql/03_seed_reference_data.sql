-- =====================================================================
-- 03_seed_reference_data.sql
-- Dữ liệu tham chiếu ổn định: vai trò, 4 kỹ năng IELTS, chủ đề cơ bản, cấu hình mặc định.
-- KHÔNG tạo tài khoản nào ở đây. Admin đầu tiên tạo bằng: npm run seed:admin (trong backend/).
-- Chạy lại nhiều lần được (idempotent). Dùng ON DUPLICATE KEY UPDATE thay vì INSERT IGNORE
-- để lỗi thật (sai kiểu dữ liệu, thiếu cột...) vẫn báo ra thay vì bị nuốt im lặng.
-- LƯU Ý: mã vai trò viết thường (admin/manager/teacher/student) vì backend, JWT và API contract dùng đúng các mã này.
-- =====================================================================
USE ielts_elearning;

INSERT INTO roles (code, name, description) VALUES
  ('admin',   'Admin',          'Quản trị toàn bộ hệ thống'),
  ('manager', 'Cán bộ quản lý', 'Theo dõi hoạt động đào tạo và tiến độ toàn hệ thống'),
  ('teacher', 'Giáo viên',      'Quản lý lớp được phân công và chấm bài'),
  ('student', 'Học viên',       'Học tập, luyện tập, thi thử và xem kết quả cá nhân')
ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description);

INSERT INTO skills (code, name, description, sort_order) VALUES
  ('listening', 'Listening', 'Kỹ năng nghe IELTS', 1),
  ('reading',   'Reading',   'Kỹ năng đọc IELTS', 2),
  ('writing',   'Writing',   'Kỹ năng viết IELTS', 3),
  ('speaking',  'Speaking',  'Kỹ năng nói IELTS', 4)
ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description), sort_order = VALUES(sort_order);

INSERT INTO topics (slug, name, description) VALUES
  ('education',           'Education',               'Chủ đề giáo dục'),
  ('work-career',         'Work and Career',         'Chủ đề công việc và nghề nghiệp'),
  ('environment',         'Environment',             'Chủ đề môi trường'),
  ('technology',          'Technology',              'Chủ đề công nghệ'),
  ('health',              'Health',                  'Chủ đề sức khỏe'),
  ('society-culture',     'Society and Culture',     'Chủ đề xã hội và văn hóa'),
  ('travel-transport',    'Travel and Transport',    'Chủ đề du lịch và giao thông'),
  ('science',             'Science',                 'Chủ đề khoa học'),
  ('media-communication', 'Media and Communication', 'Chủ đề truyền thông')
ON DUPLICATE KEY UPDATE name = VALUES(name), description = VALUES(description);

-- Giá trị JSON ghi dạng chuỗi JSON thường ('100', 'true'): cột JSON của MySQL tự phân tích, còn MariaDB không có CAST(... AS JSON).
-- Cấu hình mặc định. KHÔNG seed bảng quy đổi band IELTS vì chưa có nguồn đã xác minh (PRD v1.1, mục 5, quy tắc 11).
INSERT INTO system_settings (setting_key, value_json, description) VALUES
  ('app.timezone',                     JSON_QUOTE('UTC'),       'Múi giờ chuẩn của dữ liệu backend'),
  ('upload.max_size_mb',               '100',     'Gợi ý dung lượng tối đa; giới hạn thực tế đọc từ .env và vẫn được backend kiểm tra'),
  ('assessment.default_release_policy', JSON_QUOTE('after_grading'), 'Mặc định chỉ công bố đáp án sau khi chấm xong'),
  ('attempt.autosave_grace_seconds',   '5',       'Độ trễ mạng cho phép khi nhận autosave sát deadline'),
  ('registration.enabled',             'true',    'Cho phép học viên tự đăng ký')
ON DUPLICATE KEY UPDATE description = VALUES(description);
