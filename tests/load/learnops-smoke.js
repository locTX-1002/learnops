// Kịch bản kiểm tải & độ trễ cơ bản bằng Grafana k6.
// Chạy chủ động: k6 run -e BASE_URL=https://learnops-web.onrender.com tests/load/learnops-smoke.js
import http from "k6/http";
import { check, sleep } from "k6";

const BASE_URL = (__ENV.BASE_URL || "https://learnops-web.onrender.com").replace(/\/$/, "");
const PEAK_VUS = Number(__ENV.PEAK_VUS || 20);

export const options = {
  stages: [
    { duration: "20s", target: Math.max(5, Math.floor(PEAK_VUS / 2)) },
    { duration: "40s", target: PEAK_VUS },
    { duration: "15s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.02"],
    http_req_duration: ["p(95)<1500"],
  },
};

export default function () {
  const routes = ["/", "/login", "/signup", "/privacy"];
  for (const path of routes) {
    const res = http.get(`${BASE_URL}${path}`, {
      tags: { route: path },
    });
    check(res, {
      "status is 200 or 429": (r) => r.status === 200 || r.status === 429,
      "429 has Retry-After": (r) =>
        r.status !== 429 || Boolean(r.headers["Retry-After"] || r.headers["retry-after"]),
    });
    sleep(0.5);
  }
}
