#!/usr/bin/env bash
# بوابة ما قبل النشر: أي ملف JS فيه غلطة نحوية يوقف النشر.
set -e
cd "$(dirname "$0")/.."
fail=0
for f in assets/js/*.js; do
  out=$(node --input-type=module --check < "$f" 2>&1) || { echo "SYNTAX FAIL: $f"; echo "$out" | head -5; fail=1; }
  [ -n "$out" ] && { echo "SYNTAX FAIL: $f"; echo "$out" | head -5; fail=1; }
done
[ "$fail" -eq 0 ] && echo "precheck: all assets/js OK"
exit $fail
