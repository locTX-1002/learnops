"""Chạy psql với chuỗi postgresql:// trong biến PGDATABASE, tách ra các biến PG* để mật khẩu không nằm trên dòng lệnh."""
import os
import sys
from urllib.parse import parse_qs, unquote, urlsplit

url = urlsplit(os.environ["PGDATABASE"])
query = parse_qs(url.query)
os.environ.update(
    PGHOST=url.hostname,
    PGPORT=str(url.port or 5432),
    PGUSER=unquote(url.username),
    PGPASSWORD=unquote(url.password),
    PGDATABASE=unquote(url.path[1:]),
    PGSSLMODE=query.get("sslmode", ["require"])[0],
)
if "sslrootcert" in query:
    os.environ["PGSSLROOTCERT"] = query["sslrootcert"][0]
os.execvp("psql", ["psql", *sys.argv[1:]])
