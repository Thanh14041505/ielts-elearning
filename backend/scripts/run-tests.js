'use strict';
/**
 * Liệt kê tests/*.test.js rồi chạy bằng `node --test`.
 * Lý do không dùng `node --test tests/`: Node 20 và 22 xử lý thư mục/glob khác nhau,
 * và cmd.exe trên Windows không tự mở rộng glob. Script này chạy giống nhau ở mọi nơi.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const dir = path.join(__dirname, '..', 'tests');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).map((f) => path.join(dir, f));
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
process.exit(result.status ?? 1);
