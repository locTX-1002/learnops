#!/usr/bin/env bash
# Đo tải ở máy với đúng giới hạn gói free: web và API mỗi bên 0,1 CPU + 512 MB (Render), DB 0,25 CPU + 1 GB (Neon).
# Kết quả ở máy là ước lượng: không có độ trễ mạng, và CPU máy khác CPU của Render. TC-69 vẫn phải đo trên bản thật.
#   do-o-may.sh [thời lượng, mặc định 1m]    Đổi giới hạn: APP_CPUS=0.5 DB_CPUS=1 do-o-may.sh
set -Eeuo pipefail
# Git Bash cần đường dẫn dạng F:/... vì Docker là chương trình Windows; Linux không có pwd -W.
root=$(cd "$(dirname "$0")/../.." && (pwd -W 2> /dev/null || pwd))
duration=${1:-1m} net=do-tai
before=()
key() { openssl rand -base64 32; }
cleanup() { docker rm -f do-tai-web do-tai-api do-tai-db > /dev/null 2>&1; docker network rm $net > /dev/null 2>&1; }
trap cleanup EXIT
cleanup || true

docker build -q -t do-tai-api "$root/apps/api" > /dev/null
docker build -q -t do-tai-web "$root/apps/web" > /dev/null
docker network create $net > /dev/null
docker run -d --name do-tai-db --network $net --memory 1g -e POSTGRES_USER=chu -e POSTGRES_PASSWORD=tam -e POSTGRES_DB=learnops postgres:18.7-alpine3.25 > /dev/null
until docker exec do-tai-db pg_isready -q -h localhost -U chu -d learnops; do sleep 1; done

psql() { docker exec -i do-tai-db psql -q -v ON_ERROR_STOP=1 -U chu learnops > /dev/null; }
psql < "$root/db/roles.sql"
(cd "$root/apps/api" && dotnet tool restore && dotnet restore src/LearnOps.Api && dotnet ef migrations script --project src/LearnOps.Api -o obj/do-tai.sql) > /dev/null
psql < "$root/apps/api/obj/do-tai.sql"
psql < "$root/db/roles.sql"
password=$(openssl rand -hex 12)
python "$root/scripts/do-tai/du-lieu.py" "$password" | psql
echo "ALTER ROLE learnops_api PASSWORD 'tam'; ALTER ROLE learnops_bff PASSWORD 'tam';" | psql

internal=$(openssl rand -hex 24)
docker run -d --name do-tai-api --network $net --memory 512m \
  -e "ConnectionStrings__Api=Host=do-tai-db;Database=learnops;Username=learnops_api;Password=tam" -e "INTERNAL_API_KEY=$internal" \
  -e "Auth__CodeHmacKey=$(key)" -e "EMAIL_CONTENT_KEY=$(key)" -e Turnstile__SecretKey=1x0000000000000000000000000000000AA \
  -e "Auth__JwtSigningKey=$(openssl ecparam -name prime256v1 -genkey -noout | openssl pkcs8 -topk8 -nocrypt)" \
  -e EMAIL_PROVIDER=resend -e "EMAIL_FROM=LearnOps <thu@learnops.test>" -e RESEND_API_KEY=re_thu \
  -e OPS_ALERT_EMAIL=van-hanh@learnops.test -e App__PublicUrl=https://learnops.test do-tai-api > /dev/null
docker run -d --name do-tai-web --network $net --memory 512m \
  -e BFF_DATABASE_URL=postgresql://learnops_bff:tam@do-tai-db/learnops -e "BFF_SESSION_KEY=$(key)" -e "INTERNAL_API_KEY=$internal" \
  -e API_BASE_URL=http://do-tai-api:10000 -e APP_BASE_URL=https://learnops.test -e TURNSTILE_SITE_KEY=1x00000000000000000000AA do-tai-web > /dev/null
sleep 5

k6() { # k6 <thời lượng>
  docker run --rm -i --network $net -e BASE_URL=http://do-tai-web:10000 -e ORIGIN=https://learnops.test -e "PASSWORD=$password" \
    -e "DURATION=$1" -e "RATE=${RATE:-20}" -e LOGIN_SPREAD=0 -e FAKE_IP=1 grafana/k6:2.4.0 run --quiet - < "$root/scripts/do-tai/kich-ban.js"
}
cpu() { # Đọc từ ngoài vì image API không có shell.
  docker run --rm --cgroupns host postgres:18.7-alpine3.25 \
    sh -c "cat /sys/fs/cgroup/docker/$(docker inspect -f '{{.Id}}' "$1")/cpu.stat" | awk '/^usage_usec/ {print int($2 / 1000)}'
}

# NFR-01 đo khi hệ thống đã chạy sẵn: làm nóng ở CPU đầy đủ rồi mới siết. Lúc thức dậy đo riêng (TC-69b).
k6 "${WARM:-20s}" > /dev/null 2>&1 || true
docker exec do-tai-db psql -q -U chu learnops -c "DELETE FROM login_lockouts" > /dev/null
docker update --cpus "${APP_CPUS:-0.1}" do-tai-api do-tai-web > /dev/null
docker update --cpus "${DB_CPUS:-0.25}" do-tai-db > /dev/null
sleep "${COOL:-0}"
for name in web api db; do before[${#before[@]}]=$(cpu do-tai-$name); done
k6 "$duration" || status=$?
i=0
for name in web api db; do
  echo "do-tai-$name: đã dùng $(($(cpu do-tai-$name) - before[i])) ms CPU, $(docker stats --no-stream --format '{{.MemUsage}}' do-tai-$name)"
  i=$((i + 1))
done
exit "${status:-0}"
