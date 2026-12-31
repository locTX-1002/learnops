import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

const SRC = path.resolve(import.meta.dirname, "../src");
const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.(css|tsx?)$/.test(file))
  .map((file) => ({ file: file.replaceAll("\\", "/"), text: readFileSync(path.join(SRC, file), "utf8") }));

/** Biến khai trong CSS, trong style của React ("--at": ...) hoặc bằng setProperty("--left", ...). */
const declared = new Set(
  sources.flatMap(({ text }) => [...text.matchAll(/(--[a-z][\w-]*)["'`]?\]?\s*[:,]/g)].map((match) => match[1])),
);

// Biến chưa khai không báo lỗi: chữ hay nền chỉ mất màu, có lúc thành chữ trắng trên nền trắng.
it("biến CSS nào không có giá trị dự phòng thì phải được khai ở đâu đó", () => {
  const missing = sources
    .filter(({ file }) => file.endsWith(".css"))
    .flatMap(({ file, text }) =>
      [...text.matchAll(/var\((--[\w-]+)\s*\)/g)].filter((match) => !declared.has(match[1])).map((match) => `${file}: ${match[1]}`),
    );
  expect([...new Set(missing)]).toEqual([]);
});

// Ở nền sáng --accent và --on-action cùng màu đen, nên chữ biến mất.
it("chữ trên nền --accent dùng --on-accent", () => {
  const wrong = sources
    .filter(({ file }) => file.endsWith(".css"))
    .flatMap(({ file, text }) =>
      [...text.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
        .filter(([, , body]) => /background(-color)?:\s*var\(--accent\)/.test(body!) && /(^|[\s;])color:\s*var\(--on-action\)/.test(body!))
        .map(([, selector]) => `${file}: ${selector!.trim()}`),
    );
  expect(wrong).toEqual([]);
});
