#!/usr/bin/env bash
# Chờ tới khi địa chỉ trả đúng phiên bản vừa deploy. Render giữ bản cũ chạy nếu bản mới hỏng, nên chỉ xem "200" là chưa đủ.
#   cho-ban-moi.sh <url> <commit> [số giây chờ tối đa]
set -Eeuo pipefail
url=$1 commit=$2 limit=${3:-1200}
end=$((SECONDS + limit))
while :; do
  headers=$(curl -fsS -m 90 -o /dev/null -D - "$url" 2>/dev/null || true)
  version=$(printf '%s' "$headers" | tr -d '\r' | awk 'tolower($1) == "x-learnops-version:" { print $2 }')
  if [ "$version" = "$commit" ]; then echo "$url đang chạy $commit"; exit 0; fi
  if [ "$SECONDS" -ge "$end" ]; then echo "$url chưa chạy bản $commit sau $limit giây (đang là: ${version:-không trả lời})" >&2; exit 1; fi
  sleep 10
done
