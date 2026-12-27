import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(import.meta.dirname, "../src");
const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .map((file) => file.replaceAll("\\", "/"))
  .filter((file) => /\.tsx?$/.test(file));
const known = new Set(files);

function resolveImport(from: string, specifier: string) {
  const base = specifier.startsWith("@/") ? specifier.slice(2) : path.posix.join(path.posix.dirname(from), specifier);
  return [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((file) => known.has(file));
}

/** Bỏ qua "import type" vì nó mất sau khi biên dịch, không kéo theo code. */
const imports = new Map(
  files.map((file) => {
    const source = readFileSync(path.join(SRC, file), "utf8");
    const specifiers = [...source.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?"([@.][^"]*)"|\bimport\("([@.][^"]*)"\)/gm)];
    const targets = specifiers.map((match) => resolveImport(file, match[1] ?? match[2]));
    return [file, targets.filter((target) => target !== undefined)];
  }),
);

const crossing = (from: string, to: string) =>
  files
    .filter((file) => file.startsWith(from))
    .flatMap((file) => imports.get(file)!.filter((target) => target.startsWith(to)).map((target) => `${file} -> ${target}`));

function findCycle() {
  const done = new Set<string>();
  const trail: string[] = [];
  function visit(file: string): string[] | null {
    if (trail.includes(file)) return [...trail.slice(trail.indexOf(file)), file];
    if (done.has(file)) return null;
    trail.push(file);
    for (const target of imports.get(file)!) {
      const cycle = visit(target);
      if (cycle) return cycle;
    }
    trail.pop();
    done.add(file);
    return null;
  }
  for (const file of files) {
    const cycle = visit(file);
    if (cycle) return cycle;
  }
  return null;
}

describe("ranh giới import của web", () => {
  it("đọc được import thật, không phải danh sách rỗng", () => {
    expect([...imports.values()].flat().length).toBeGreaterThan(300);
  });

  it("code chạy trên trình duyệt không lấy code giữ bí mật của BFF", () => {
    expect(crossing("features/", "server/")).toEqual([]);
  });

  it("BFF không phụ thuộc giao diện", () => {
    expect(crossing("server/", "features/")).toEqual([]);
  });

  it("chỉ route mới biết tới app/", () => {
    expect([...crossing("features/", "app/"), ...crossing("server/", "app/")]).toEqual([]);
  });

  it("không có vòng import giữa các file", () => {
    expect(findCycle()).toBeNull();
  });
});
