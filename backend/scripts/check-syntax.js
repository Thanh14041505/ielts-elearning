'use strict';
/**
 * "Lint" tối thiểu không cần thư viện: biên dịch thử mọi file .js trong src/scripts/tests
 * để phát hiện lỗi cú pháp sớm. (Chưa cài ESLint; có thể bổ sung sau.)
 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const roots = ['src', 'scripts', 'tests'].map((d) => path.join(__dirname, '..', d));
const files = [];
const walk = (dir) => {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.js')) files.push(p);
  }
};
roots.forEach(walk);

let failed = 0;
for (const f of files) {
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (err) {
    failed += 1;
    console.error(`Lỗi cú pháp: ${f}\n${err.stderr}`);
  }
}
console.log(`Đã kiểm tra ${files.length} file, ${failed} lỗi.`);
process.exit(failed ? 1 : 0);
