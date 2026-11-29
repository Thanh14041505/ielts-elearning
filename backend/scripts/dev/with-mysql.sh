#!/bin/bash
# Chạy MỘT lệnh bất kỳ với MySQL thật vừa được bật trong CÙNG lệnh (tiến trình nền bị dừng giữa các lệnh trong môi trường làm việc này).
# Cách dùng (từ thư mục backend/):
#   REBUILD=1 bash scripts/dev/with-mysql.sh npm run test:integration      # dựng lại DB từ sql/01..03 rồi chạy test thật
#   bash scripts/dev/with-mysql.sh node --test tests/speakingGrading.test.js
# - REBUILD=1: xóa và dựng lại DB `ielts_elearning` và `ielts_elearning_test` (BẮT BUỘC sau mỗi lần sửa sql/02_schema.sql).
#   Đặt REBUILD ở ĐÚNG VỊ TRÍ trước `bash` (đặt sau sẽ chỉ có tác dụng với lệnh con, DB không được dựng lại: lỗi đã từng gặp).
# - Yêu cầu: đã cài mysql-server (apt-get update && apt-get install -y mysql-server). Chạy bằng root, MySQL lắng nghe 127.0.0.1:3306.
# - Cuối lệnh tự tắt MySQL. Mã thoát là mã thoát của lệnh con.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SQL="$HERE/../../../sql"
BACKEND="$HERE/../.."
rm -f /var/run/mysqld/*.sock /var/run/mysqld/*.lock /var/run/mysqld/*.pid   # file khóa cũ (PID cũ có thể trùng tiến trình khác) làm MySQL không lên
mkdir -p /var/run/mysqld && chown mysql:mysql /var/run/mysqld
if [ ! -d /var/lib/mysql/mysql ]; then mysqld --initialize-insecure --user=mysql >/tmp/mysql_init.log 2>&1; fi
mysqld --user=mysql --skip-networking=0 --bind-address=127.0.0.1 >/tmp/mysqld.log 2>&1 &
for i in $(seq 1 60); do mysqladmin -uroot ping >/dev/null 2>&1 && break; sleep 1; done
mysqladmin -uroot ping >/dev/null 2>&1 || { echo "MySQL không lên"; tail -20 /tmp/mysqld.log; exit 1; }
# root mặc định dùng auth_socket nên không đăng nhập được qua TCP; đổi sang mật khẩu rỗng cho môi trường thử.
mysql -uroot -e "ALTER USER 'root'@'localhost' IDENTIFIED WITH mysql_native_password BY ''; FLUSH PRIVILEGES" 2>/dev/null
if [ "$REBUILD" = "1" ] || ! mysql -uroot -e "USE ielts_elearning_test" 2>/dev/null; then
  mysql -uroot -e "DROP DATABASE IF EXISTS ielts_elearning_test; DROP DATABASE IF EXISTS ielts_elearning"
  for f in 01_create_database 02_schema 03_seed_reference_data; do mysql -uroot --default-character-set=utf8mb4 < "$SQL/$f.sql" || exit 1; done
  mysql -uroot -e "CREATE DATABASE ielts_elearning_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
  for f in 02_schema 03_seed_reference_data; do sed 's/ielts_elearning/ielts_elearning_test/g' "$SQL/$f.sql" | mysql -uroot --default-character-set=utf8mb4 || exit 1; done
  echo "DB dựng xong"
fi
export JWT_ACCESS_SECRET=test-secret-test-secret-test-secret-123456 DB_HOST=127.0.0.1 DB_PORT=3306 DB_USER=root DB_PASSWORD= DB_NAME=ielts_elearning_test TEST_DB=1 RUN_DB_TESTS=1
cd "$BACKEND"
"$@"
rc=$?
mysqladmin -uroot shutdown >/dev/null 2>&1
exit $rc
