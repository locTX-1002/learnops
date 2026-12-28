// TC-69a, NFR-01: 20 request/giây qua web, chia đều 30 tài khoản, 70% đọc và 30% ghi. p95 của mỗi nhóm phải dưới 300 ms.
// Biến: BASE_URL, ORIGIN (mặc định bằng BASE_URL), PASSWORD, DURATION (5m), LOGIN_SPREAD giây (120), FAKE_IP=1 khi chạy ở máy.
import http from "k6/http";
import { check, fail, sleep } from "k6";
import exec from "k6/execution";
import { Trend } from "k6/metrics";

const BASE = __ENV.BASE_URL;
const ORIGIN = __ENV.ORIGIN || BASE;
const ACCOUNTS = 30;
const LOGIN_SPREAD = Number(__ENV.LOGIN_SPREAD || 120);
const reads = new Trend("nhom_doc", true);
const writes = new Trend("nhom_ghi", true);

export const options = {
  setupTimeout: "10m",
  scenarios: {
    tai: {
      executor: "constant-arrival-rate",
      rate: Number(__ENV.RATE || 20),
      timeUnit: "1s",
      duration: __ENV.DURATION || "5m",
      preAllocatedVUs: 30,
      maxVUs: 100,
    },
  },
  thresholds: {
    nhom_doc: ["p(95)<300"],
    nhom_ghi: ["p(95)<300"],
    http_req_failed: ["rate<0.01"],
    dropped_iterations: ["count==0"],
  },
  summaryTrendStats: ["med", "p(95)", "p(99)", "max"],
};

const json = (cookie) => ({
  headers: {
    "Content-Type": "application/json",
    Origin: ORIGIN,
    ...(cookie && { Cookie: cookie }),
  },
});

function login(index) {
  const params = json();
  // Ở máy không có proxy đứng trước, nên giả IP để 30 lần đăng nhập không bị tính chung một nguồn.
  if (__ENV.FAKE_IP) params.headers["X-Forwarded-For"] = `203.0.113.${index + 1}`;
  const body = JSON.stringify({ email: `do-tai-${index + 1}@learnops.test`, password: __ENV.PASSWORD });
  const res = http.post(`${BASE}/bff/auth/login`, body, params);
  if (res.status !== 200) fail(`Đăng nhập tài khoản ${index + 1} trả ${res.status}`);
  // Cookie __Host- bắt buộc Secure nên k6 không tự gửi khi đo http ở máy: gắn tay.
  return res.headers["Set-Cookie"].split(";")[0];
}

export function setup() {
  return Array.from({ length: ACCOUNTS }, (_, index) => {
    const cookie = login(index);
    const roadmap = http.get(`${BASE}/bff/api/roadmaps`, json(cookie)).json("items.0.id");
    const detail = http.get(`${BASE}/bff/api/roadmaps/${roadmap}`, json(cookie)).json();
    const item = detail.weeks[0].items[0];
    sleep(LOGIN_SPREAD / ACCOUNTS);
    return { cookie, roadmap, item: item.id };
  });
}

function record(trend, res, status) {
  trend.add(res.timings.duration);
  check(res, { "đúng mã trả về": (r) => r.status === status });
  return res;
}

export default function (accounts) {
  const turn = exec.scenario.iterationInTest;
  const { cookie, roadmap, item } = accounts[turn % ACCOUNTS];
  const params = json(cookie);
  const read = (path) => record(reads, http.get(`${BASE}/bff/api/${path}`, params), 200);

  // Đổi việc sau mỗi vòng 30 tài khoản, để tài khoản nào cũng làm đủ 10 việc.
  switch ((turn + Math.floor(turn / ACCOUNTS)) % 10) {
    case 0:
    case 1:
      return read("dashboard");
    case 2:
    case 3:
      return read("notes?limit=20");
    case 4:
    case 5:
      return read(`notes?limit=20&q=${encodeURIComponent(["docker", "tim kiem", "khoa ngoai"][turn % 3])}`);
    case 6:
      return read(`roadmaps/${roadmap}`);
    case 7:
    case 8: {
      const body = { title: `Ghi chú ${turn}`, contentMd: "Nội dung đo tải. ".repeat(40), itemId: item };
      return record(writes, http.post(`${BASE}/bff/api/notes`, JSON.stringify(body), params), 201);
    }
    default: {
      // Đọc phiên bản hiện tại trước khi lưu, đúng như trang ghi chú làm.
      const id = read("notes?limit=1").json("items.0.id");
      const note = read(`notes/${id}`).json();
      const body = { title: note.title, contentMd: `${note.contentMd}\nSửa ${turn}`, itemId: note.itemId, version: note.version, overwrite: false };
      return record(writes, http.put(`${BASE}/bff/api/notes/${id}`, JSON.stringify(body), params), 200);
    }
  }
}
