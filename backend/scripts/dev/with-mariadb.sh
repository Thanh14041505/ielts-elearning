#!/bin/bash
# Giống with-mysql.sh nhưng dùng MariaDB: chạy MỘT lệnh với MariaDB thật vừa được bật trong CÙNG lệnh, để kiểm tra mã SQL chạy được trên cả hai hệ.
# Cách dùng (từ thư mục backend/):   REBUILD=1 bash scripts/dev/with-mariadb.sh npm run test:integration
# Yêu cầu: apt-get install -y mariadb-server (không cài chung với mysql-server), chạy bằng root, cổng 3306.
# Dùng datadir riêng /var/lib/mariadb_test để không đụng dữ liệu MariaDB/MySQL có sẵn.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SQL="$HERE/../../../sql"
BACKEND="$HERE/../.."
DATADIR=/var/lib/mariadb_test
rm -f /run/mysqld/*.sock /run/mysqld/*.pid; mkdir -p /run/mysqld && chown mysql:mysql /run/mysqld
if [ ! -d $DATADIR/mysql ]; then mkdir -p $DATADIR && chown mysql:mysql $DATADIR; mariadb-install-db --user=mysql --datadir=$DATADIR --auth-root-authentication-method=normal >/tmp/maria_init.log 2>&1; fi
mariadbd --user=mysql --datadir=$DATADIR --bind-address=127.0.0.1 --port=3306 >/tmp/mariadbd.log 2>&1 &
for i in $(seq 1 60); do mariadb-admin -uroot ping >/dev/null 2>&1 && break; sleep 1; done
mariadb-admin -uroot ping >/dev/null 2>&1 || { echo "MariaDB không lên"; tail -20 /tmp/mariadbd.log; exit 1; }
if [ "$REBUILD" = "1" ] || ! mariadb -uroot -e "USE ielts_elearning_test" 2>/dev/null; then
  mariadb -uroot -e "DROP DATABASE IF EXISTS ielts_elearning_test; DROP DATABASE IF EXISTS ielts_elearning"
  for f in 01_create_database 02_schema 03_seed_reference_data; do mariadb -uroot --default-character-set=utf8mb4 < "$SQL/$f.sql" || { echo "LỖI dựng $f"; exit 1; }; done
  mariadb -uroot -e "CREATE DATABASE ielts_elearning_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
  for f in 02_schema 03_seed_reference_data; do sed 's/ielts_elearning/ielts_elearning_test/g' "$SQL/$f.sql" | mariadb -uroot --default-character-set=utf8mb4 || { echo "LỖI dựng test $f"; exit 1; }; done
  echo "DB dựng xong"
fi
export JWT_ACCESS_SECRET=test-secret-test-secret-test-secret-123456 DB_HOST=127.0.0.1 DB_PORT=3306 DB_USER=root DB_PASSWORD= DB_NAME=ielts_elearning_test TEST_DB=1 RUN_DB_TESTS=1
cd "$BACKEND"
"$@"
rc=$?
mariadb-admin -uroot shutdown >/dev/null 2>&1
exit $rc
