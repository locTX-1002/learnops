#!/usr/bin/env bash
# Khôi phục một bản sao lưu vào DB TRỐNG (NFR-05, TC-73). Chạy ở máy giữ khóa bí mật age, không chạy trên GitHub.
#   khoi-phuc.sh <file.dump.age> <file-khoa-age> <postgresql://chu-db@host/db>
# Xong thì chạy db/roles.sql để cấp lại quyền cho các user runtime, vì bản sao lưu không mang theo quyền.
set -Eeuo pipefail

if [ $# -ne 3 ]; then sed -n '2,4p' "$0" >&2; exit 2; fi
file=$1 key=$2 target=$3

# Không bao giờ ghi đè: DB đích đã có bảng thì dừng.
tables=$(psql "$target" -X -A -t -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_tables WHERE schemaname IN ('public', 'bff', 'migrations')")
if [ "$tables" != 0 ]; then echo "DB đích đã có $tables bảng, dừng lại. Hãy dùng DB trống." >&2; exit 1; fi

age --decrypt --identity "$key" "$file" \
  | pg_restore --dbname="$target" --no-owner --no-privileges --exit-on-error --single-transaction
psql "$target" -X -A -t -c "SELECT 'Đã khôi phục: ' || count(*) || ' người dùng' FROM public.users"
