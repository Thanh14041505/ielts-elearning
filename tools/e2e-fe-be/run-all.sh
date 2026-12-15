#!/bin/bash
# Chạy lần lượt cả 6 script, mỗi script một backend kiểm thử mới (dữ liệu sạch). In dòng cuối của từng script và tổng số PASS.
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$HERE"
fail=0; total=0
for f in 0*.mjs; do
  out=$(bash run.sh "$f" 2>&1)
  n=$(echo "$out" | grep -c '^PASS')
  total=$((total+n))
  if echo "$out" | grep -q '^FAIL\|❌'; then fail=1; echo "❌ $f"; echo "$out" | grep '^FAIL'; else echo "✅ $f ($n kiểm tra)"; fi
done
echo "Tổng: $total kiểm tra qua"
exit $fail
