#!/usr/bin/env bash
# Sao lưu DB: pg_dump, mã hóa bằng khóa công khai age, tải lên R2, ghi kết quả vào job_runs (ADR-0005, NFR-05).
# Cần: pg_dump/psql cùng major version với DB, age, aws. Không in chuỗi kết nối hay khóa ra log.
#
# Biến: BACKUP_DATABASE   postgresql://learnops_backup:...@host/db?sslmode=require (Neon: host không có "-pooler")
#       BACKUP_AGE_RECIPIENT  khóa công khai age1...
#       BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY
set -Eeuo pipefail
umask 077

for name in BACKUP_DATABASE BACKUP_AGE_RECIPIENT BACKUP_S3_ENDPOINT BACKUP_S3_BUCKET AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY; do
  if [ -z "${!name:-}" ]; then echo "Thiếu biến $name" >&2; exit 2; fi
done
export AWS_DEFAULT_REGION=auto AWS_PAGER=''
# Bản aws mới gửi thêm checksum mà kho tương thích S3 có thể không hiểu; đã có Content-MD5 kiểm nội dung.
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

# BR-13 hứa 7 ngày; R2 xóa file quá hạn trễ tối đa khoảng 1 ngày.
readonly MAX_AGE_DAYS=8
readonly PREFIX=learnops-

started_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
file="$PREFIX$(date -u +%Y%m%dT%H%M%SZ).dump.age"
work=$(mktemp -d)
step=dump
saved=false

query() { psql "$BACKUP_DATABASE" -X -q -A -t -v ON_ERROR_STOP=1 "$@"; }
r2() { aws --endpoint-url "$BACKUP_S3_ENDPOINT" s3api "$@"; }

# failed_steps trống nghĩa là thành công.
record() {
  query -v started="$started_at" -v failed="$1" <<'SQL'
INSERT INTO public.job_runs (id, job, started_at, finished_at, succeeded, failed_steps)
VALUES (gen_random_uuid(), 'backup', :'started', greatest(now(), :'started'::timestamptz), :'failed' = '', nullif(:'failed', ''));
SQL
}

finish() {
  local code=$?
  trap - EXIT
  rm -rf "$work"
  if [ "$code" -ne 0 ]; then
    echo "Sao lưu lỗi ở bước: $step" >&2
    # Bản mới đã an toàn thì giữ kết quả thành công; workflow vẫn đỏ và GitHub gửi email.
    if [ "$saved" = false ]; then record "$step" || echo "Không ghi được kết quả lỗi vào job_runs" >&2; fi
  fi
  exit "$code"
}
trap finish EXIT

pg_dump --dbname="$BACKUP_DATABASE" --format=custom --no-owner --no-privileges --file="$work/db.dump"
# Bản dump đọc lại được và có dữ liệu người dùng thì mới đáng cất.
pg_restore --list "$work/db.dump" > "$work/list"
grep -q 'TABLE DATA public users' "$work/list"

step=encrypt
age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" --output "$work/$file" "$work/db.dump"
rm "$work/db.dump"

step=upload
size=$(wc -c < "$work/$file" | tr -d ' ')
r2 put-object --bucket "$BACKUP_S3_BUCKET" --key "$file" --body "$work/$file" \
  --content-md5 "$(openssl dgst -md5 -binary "$work/$file" | base64)" > /dev/null
[ "$(r2 head-object --bucket "$BACKUP_S3_BUCKET" --key "$file" --query ContentLength --output text)" = "$size" ]

step=record
record ''
saved=true
if [ -n "${GITHUB_OUTPUT:-}" ]; then echo "saved=true" >> "$GITHUB_OUTPUT"; fi

# Bản mới đã xong. Từ đây lỗi là do kho thiếu bản cũ hoặc giữ quá hạn.
step=retention
r2 list-objects-v2 --bucket "$BACKUP_S3_BUCKET" --prefix "$PREFIX" --query 'Contents[].Key' --output text | tr '\t' '\n' | sort > "$work/keys"
oldest="$PREFIX$(date -u -d "@$(($(date -u +%s) - MAX_AGE_DAYS * 86400))" +%Y%m%dT%H%M%SZ)"
awk -v oldest="$oldest" '$0 < oldest { bad = 1; print "Còn bản quá hạn: " $0 } END { exit bad }' "$work/keys" >&2
# Mỗi lần thành công trong 7 ngày gần nhất phải còn một file. Hệ thống mới chạy thì số này nhỏ hơn 7.
expected=$(query -c "SELECT count(*) FROM public.job_runs WHERE job = 'backup' AND succeeded AND started_at > now() - interval '6 days 12 hours'")
recent="$PREFIX$(date -u -d "@$(($(date -u +%s) - 6 * 86400 - 43200))" +%Y%m%dT%H%M%SZ)"
actual=$(awk -v recent="$recent" '$0 > recent' "$work/keys" | wc -l | tr -d ' ')
if [ "$actual" -lt "$expected" ]; then
  echo "Thiếu bản sao lưu: cần $expected, có $actual" >&2
  exit 1
fi

echo "Đã sao lưu $file ($size byte), trong kho có $actual bản của 7 ngày gần nhất."
