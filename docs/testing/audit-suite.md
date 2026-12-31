# Bộ 5 công cụ Audit toàn diện cho LearnOps

Tài liệu này gom cách chạy bộ kiểm tra chất lượng toàn diện ở Đợt 3, bổ sung cho Playwright + `@axe-core/playwright` + CodeQL + gitleaks có sẵn.

| Công cụ | File cấu hình | Cách chạy |
| --- | --- | --- |
| **Lighthouse CI** | `apps/web/lighthouserc.json`, `.github/workflows/audit-lighthouse.yml` | Chạy thủ công tab Actions (`audit-lighthouse`) hoặc tự chạy 09:00 thứ Hai (giờ VN) |
| **OWASP ZAP Baseline** | `.github/workflows/audit-zap.yml` | Chạy thủ công tab Actions (`audit-zap`) hoặc 09:30 thứ Hai |
| **SonarCloud** | `sonar-project.properties`, `.github/workflows/sonarcloud.yml` | Tự chạy trên `main` sau khi thêm secret `SONAR_TOKEN` |
| **Grafana k6** | `tests/load/learnops-smoke.js` | Local: `k6 run -e BASE_URL=https://learnops-web.onrender.com tests/load/learnops-smoke.js` |
| **Playwright Visual Regression** | `apps/web/e2e/` (`toHaveScreenshot()`) | Thiết lập baseline sau khi chốt giao diện landing + 9 mini-game |

## Bật SonarCloud (làm tay 1 lần)
1. Đăng nhập `https://sonarcloud.io` bằng tài khoản GitHub và authorize repo `locTX-1002/learnops` (miễn phí cho repo public).
2. Chọn **Manually** → lấy `SONAR_TOKEN`.
3. Vào GitHub Repo → **Settings → Secrets and variables → Actions** → thêm `SONAR_TOKEN`.
4. Nếu chưa thêm secret, workflow `audit-sonarcloud` tự bỏ qua an toàn mà không làm đỏ CI.

## Lưu ý khi chạy k6 trên Render free
- Giữ mặc định `PEAK_VUS=20` để không làm nghẽn người dùng thật; kiểm kỹ các response `429` có kèm header `Retry-After`.
