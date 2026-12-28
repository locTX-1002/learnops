"""In SQL tạo dữ liệu đo tải: 30 tài khoản do-tai-N@learnops.test, mỗi tài khoản 200 ghi chú và 3 lộ trình (TC-69).

  python du-lieu.py <mật khẩu> | psql <chuỗi chủ DB>
  python du-lieu.py --xoa | psql <chuỗi chủ DB>

Chạy lại được: dữ liệu đo tải cũ bị xóa trước. Không đụng tới tài khoản khác.
"""
import base64
import hashlib
import os
import struct
import sys

sys.stdout.reconfigure(encoding="utf-8", newline="\n")
DELETE = "DELETE FROM users WHERE email::text ~ '^do-tai-[0-9]+@learnops\\.test$';"


def identity_hash(password: str) -> str:
    """Định dạng v3 của ASP.NET Core Identity: PBKDF2-HMAC-SHA512, 100.000 vòng."""
    salt, rounds = os.urandom(16), 100_000
    key = hashlib.pbkdf2_hmac("sha512", password.encode(), salt, rounds, 32)
    return base64.b64encode(b"\x01" + struct.pack(">III", 2, rounds, len(salt)) + salt + key).decode()


if len(sys.argv) != 2:
    sys.exit(__doc__)
if sys.argv[1] == "--xoa":
    print(DELETE)
    sys.exit()

print(f"""BEGIN;
{DELETE}
INSERT INTO users (id, email, display_name, email_verified_at, password_hash, security_stamp, created_at, updated_at)
SELECT gen_random_uuid(), 'do-tai-' || n || '@learnops.test', 'Đo tải ' || n, now(), '{identity_hash(sys.argv[1])}', gen_random_uuid()::text, now(), now()
FROM generate_series(1, 30) AS n;

CREATE TEMP TABLE nguoi ON COMMIT DROP AS SELECT id FROM users WHERE email::text LIKE 'do-tai-%@learnops.test';

INSERT INTO roadmaps (id, user_id, title, created_at, updated_at)
SELECT gen_random_uuid(), u.id, 'Lộ trình ' || n, now(), now() - n * interval '1 day' FROM nguoi u, generate_series(1, 3) AS n;
INSERT INTO weeks (id, roadmap_id, user_id, position, name, created_at, updated_at)
SELECT gen_random_uuid(), r.id, r.user_id, n, 'Tuần ' || n, now(), now()
FROM roadmaps r JOIN nguoi u ON u.id = r.user_id, generate_series(1, 12) AS n;
INSERT INTO items (id, week_id, roadmap_id, user_id, position, title, status, completed_at, created_at, updated_at)
SELECT gen_random_uuid(), w.id, w.roadmap_id, w.user_id, n, 'Mục học ' || n,
       (CASE WHEN w.position <= 4 THEN 'done' ELSE 'todo' END)::item_status,
       CASE WHEN w.position <= 4 THEN now() END, now(), now()
FROM weeks w JOIN nguoi u ON u.id = w.user_id, generate_series(1, 5) AS n;
INSERT INTO notes (id, user_id, title, content_md, created_at, updated_at)
SELECT gen_random_uuid(), u.id, 'Ghi chú ' || n,
       repeat((ARRAY['Cài Docker và chạy container. ', 'Khóa ngoại giữ dữ liệu khớp nhau. ', 'Tìm kiếm không dấu trong Postgres. '])[1 + n % 3], 30),
       now(), now() - n * interval '1 hour'
FROM nguoi u, generate_series(1, 200) AS n;
COMMIT;
ANALYZE;""")
