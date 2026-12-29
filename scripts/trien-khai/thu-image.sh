#!/usr/bin/env bash
# Chạy thử image như trên Render (512 MB RAM) và chờ trang kiểm tra trả đúng phiên bản. Không cần DB.
#   thu-image.sh <api|web|ai> <tên image>
set -Eeuo pipefail
app=$1 image=$2 name="thu-$1-$$" version=thu-nghiem
here=$(cd "$(dirname "$0")" && pwd)
trap 'docker logs "$name" 2>&1 | tail -20; docker rm -f "$name" > /dev/null' EXIT
key() { openssl rand -base64 32; }

if [ "$app" = api ]; then
  path=/health
  settings=(
    -e "ConnectionStrings__Api=Host=khong-co;Database=x;Username=x;Password=x"
    -e "INTERNAL_API_KEY=$(key)" -e "Auth__CodeHmacKey=$(key)" -e "EMAIL_CONTENT_KEY=$(key)"
    -e "Auth__JwtSigningKey=$(openssl ecparam -name prime256v1 -genkey -noout | openssl pkcs8 -topk8 -nocrypt)"
    -e Turnstile__SecretKey=1x0000000000000000000000000000000AA
    -e EMAIL_PROVIDER=resend -e "EMAIL_FROM=LearnOps <thu@learnops.test>" -e RESEND_API_KEY=re_thu
    -e OPS_ALERT_EMAIL=van-hanh@learnops.test -e App__PublicUrl=https://learnops.test
  )
elif [ "$app" = ai ]; then
  path=/health
  settings=(-e "INTERNAL_API_KEY=$(key)")
else
  path=/login
  settings=(
    -e BFF_DATABASE_URL=postgresql://x:x@khong-co/x -e "BFF_SESSION_KEY=$(key)" -e "INTERNAL_API_KEY=$(key)"
    -e API_BASE_URL=https://khong-co.test -e APP_BASE_URL=https://learnops.test -e TURNSTILE_SITE_KEY=1x00000000000000000000AA
  )
fi

docker run -d --name "$name" --memory 512m -p 127.0.0.1::10000 -e "RENDER_GIT_COMMIT=$version" "${settings[@]}" "$image" > /dev/null
port=$(docker port "$name" 10000/tcp | head -1 | sed 's/.*://')
bash "$here/cho-ban-moi.sh" "http://127.0.0.1:$port$path" "$version" 60
