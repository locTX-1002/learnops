#!/usr/bin/env bash
# Cập nhật DB trước khi deploy: tạo user và quyền, chạy migration, rồi áp lại quyền cho bảng mới (ADR-0002, ADR-0006).
#   OWNER_DATABASE=postgresql://chu:...@host/db?sslmode=require  cap-nhat-db.sh <file efbundle>
set -Eeuo pipefail
: "${OWNER_DATABASE:?Thiếu biến OWNER_DATABASE}"
bundle=${1:?Thiếu đường dẫn efbundle}
root=$(cd "$(dirname "$0")/../.." && pwd)

roles() { psql "$OWNER_DATABASE" -X -q -v ON_ERROR_STOP=1 -f "$root/db/roles.sql"; }

# Npgsql không đọc được dạng postgresql://, nên đổi sang dạng khóa=giá trị. Truyền bằng biến môi trường để không lộ trong danh sách tiến trình.
ConnectionStrings__Owner=$(python3 - <<'PY'
import os
from urllib.parse import parse_qs, unquote, urlsplit
url = urlsplit(os.environ["OWNER_DATABASE"])
quote = lambda text: "'" + text.replace("'", "''") + "'"
mode = {"verify-full": "VerifyFull", "verify-ca": "VerifyCA", "require": "Require", "disable": "Disable"}
ssl = mode[parse_qs(url.query).get("sslmode", ["require"])[0]]
print(f"Host={url.hostname};Port={url.port or 5432};Database={quote(unquote(url.path[1:]))};"
      f"Username={quote(unquote(url.username))};Password={quote(unquote(url.password))};SSL Mode={ssl}")
PY
)
export ConnectionStrings__Owner

roles
"$bundle"
roles
echo "DB đã cập nhật."
