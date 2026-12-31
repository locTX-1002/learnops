import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { forwardToApi, OPEN_RESOURCES } from "@/server/api-gateway";
import type { BffRuntime } from "@/server/bff-runtime";

const FEATURES = path.resolve(import.meta.dirname, "../src/features");
const CALL = /(?:callApi(?:<[^(]*>)?\(\s*"[A-Z]+",\s*|(?:useApiData|useEditable|usePagedList)(?:<[^(]*>)?\(\s*)["`]([a-z-]+)/g;

/** Test trình duyệt giả cả cổng, nên thiếu một dòng ở cổng thì chỉ hỏng khi chạy thật. */
it("mọi API giao diện gọi đều được cổng cho qua", () => {
  const called = new Set(
    readdirSync(FEATURES, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file))
      .flatMap((file) => [...readFileSync(path.join(FEATURES, file), "utf8").matchAll(CALL)].map((match) => match[1]!)),
  );
  expect([...called]).toEqual(expect.arrayContaining(["dashboard", "homeworks", "items", "notes", "roadmaps", "trash", "weeks"]));
  expect(OPEN_RESOURCES.has("today")).toBe(true);
  expect([...called].filter((resource) => resource !== "auth" && !OPEN_RESOURCES.has(resource))).toEqual([]);
});

/** Các đường này có cổng riêng, giới hạn riêng. Đi vòng qua cổng chung thì link từ trang khác tiêu được lượt tải dữ liệu trong ngày. */
it.each([
  ["GET", "me/export"],
  ["GET", "ME/export"],
  ["GET", "me/Export"],
  ["POST", "ai/chat/stream"],
  ["POST", "ai/roadmap/from-text"],
  ["POST", "ai/roadmap/from-pdf"],
])("%s %s không đi qua cổng chung", async (method, target) => {
  const runtime = { config: { appOrigin: "https://learnops.test", trustedProxyHops: 1 }, log: () => undefined } as unknown as BffRuntime;
  const request = new Request(`https://learnops.test/bff/api/${target}`, {
    method,
    headers: { origin: "https://learnops.test", cookie: "__Host-sid=x" },
  });
  const response = await forwardToApi(request, target.split("/"), runtime);
  expect(response.status).toBe(404);
});
