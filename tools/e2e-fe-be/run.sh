#!/bin/bash
# Chạy MỘT script kiểm thử: bật backend kiểm thử (nền), chạy script bằng vite-node với cờ API thật, rồi tắt backend.
# Cách dùng (từ thư mục tools/e2e-fe-be):   bash run.sh 01-luong-chinh.mjs      hoặc   bash run-all.sh
# Với MySQL thật:  (từ backend/)  bash scripts/dev/with-mysql.sh bash -c 'cd ../tools/e2e-fe-be && REAL=1 bash run-all.sh'
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$HERE"
NODE_PATH="$HERE/../../backend/node_modules" node serve.js > serve.log 2>&1 &
SP=$!
for i in $(seq 1 40); do curl -s -m 1 localhost:4000/api/v1/health >/dev/null && break; sleep 0.5; done
export VITE_USE_MOCK_QUESTIONS=false VITE_USE_MOCK_ASSESSMENTS=false VITE_USE_MOCK_ATTEMPTS=false VITE_USE_MOCK_GRADING=false VITE_USE_MOCK_ANALYTICS=false VITE_USE_MOCK_DISCUSSIONS=false
npx vite-node --root "$HERE/../../frontend" "$@"
RC=$?
kill $SP 2>/dev/null
exit $RC
