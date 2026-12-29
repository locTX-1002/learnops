import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { OPEN_RESOURCES } from "@/server/api-gateway";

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
