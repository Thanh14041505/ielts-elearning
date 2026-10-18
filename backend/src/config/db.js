'use strict';
const mysql = require('mysql2/promise');

/**
 * Tạo connection pool dùng chung cho toàn ứng dụng (không mở connection mới cho từng query).
 */
function createPool(dbConfig) {
  const pool = mysql.createPool({
    host: dbConfig.host,
    port: dbConfig.port,
    user: dbConfig.user,
    password: dbConfig.password,
    database: dbConfig.database,
    waitForConnections: true,
    connectionLimit: dbConfig.connectionLimit,
    queueLimit: 0,
    charset: 'utf8mb4',
    enableKeepAlive: true,
    // Toàn bộ DATETIME được lưu và đọc theo UTC. Nếu thiếu 'Z', mysql2 sẽ dùng múi giờ máy chủ
    // và deadline bài thi có thể lệch nhiều giờ khi deploy sang máy khác múi giờ.
    timezone: 'Z',
    // Cột DATE (ngày bắt đầu/kết thúc lớp) trả về chuỗi 'YYYY-MM-DD' thay vì Date, tránh lệch ngày do múi giờ.
    dateStrings: ['DATE'],
  });

  // Ép phiên MySQL về UTC để NOW()/CURRENT_TIMESTAMP trong DB cũng là UTC, khớp với JS.
  pool.on('connection', (conn) => {
    conn.query("SET time_zone = '+00:00'");
  });

  return pool;
}

module.exports = { createPool };
