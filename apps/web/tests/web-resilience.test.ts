import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { callApi } from "@/features/api/api-client";
import { resolveSyncedLink } from "@/features/homeworks/homework-data";

const APP_DIR = path.resolve(import.meta.dirname, "../src/app");

describe("callApi với AbortSignal", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("trả mã aborted và không chuyển trang khi request bị hủy", async () => {
    const controller = new AbortController();
    const replace = vi.fn();
    vi.stubGlobal("location", { pathname: "/notes", search: "", replace });
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      }),
    );

    const pending = callApi("GET", "notes", "vi", undefined, { signal: controller.signal });
    controller.abort();
    const result = await pending;

    expect(result).toEqual({ ok: false, problem: { status: 0, code: "aborted", errors: {} } });
    expect(replace).not.toHaveBeenCalled();
  });

  it("không chuyển hướng sang đăng nhập nếu phản hồi 401 về sau khi đã hủy", async () => {
    const controller = new AbortController();
    const replace = vi.fn();
    vi.stubGlobal("location", { pathname: "/dashboard", search: "", replace });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        controller.abort();
        return new Response(JSON.stringify({ code: "unauthenticated" }), {
          status: 401,
          headers: { "content-type": "application/json" },
        });
      }),
    );

    const result = await callApi("GET", "dashboard", "vi", undefined, { signal: controller.signal });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problem.code).toBe("unauthenticated");
    }
    expect(replace).not.toHaveBeenCalled();
  });

  it("giữ nguyên mã network cho lỗi mạng thông thường", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );

    const result = await callApi("GET", "me", "vi");

    expect(result).toEqual({ ok: false, problem: { status: 0, code: "network", errors: {} } });
  });
});

describe("đồng bộ link bài tập khi tải lại", () => {
  it("giữ nguyên chữ người dùng đang gõ nếu bản máy chủ chưa đổi", () => {
    expect(resolveSyncedLink("https://github.com/u/draft", "https://github.com/u/old", "https://github.com/u/old")).toBe(
      "https://github.com/u/draft",
    );
  });

  it("cập nhật theo bản máy chủ mới khi tab khác đã đổi link", () => {
    expect(resolveSyncedLink("https://github.com/u/draft", "https://github.com/u/old", "https://github.com/u/new")).toBe(
      "https://github.com/u/new",
    );
  });

  it("xóa ô nhập nếu bản máy chủ đã xóa link", () => {
    expect(resolveSyncedLink("https://github.com/u/draft", "https://github.com/u/old", "")).toBe("");
  });
});

describe("fallback màu CSS cho trình duyệt cũ", () => {
  it("khai báo hex fallback trước @supports (color: light-dark(...))", () => {
    const css = readFileSync(path.join(APP_DIR, "styles/base.css"), "utf8");
    const supportsIndex = css.indexOf("@supports (color: light-dark(white, black))");
    expect(supportsIndex).toBeGreaterThan(0);

    const beforeSupports = css.slice(0, supportsIndex);
    for (const token of ["--ground:", "--surface:", "--ink:", "--accent:"]) {
      expect(beforeSupports, token).toContain(token);
    }
    expect(beforeSupports).not.toContain("light-dark(");
    expect(beforeSupports).toContain("@media (prefers-color-scheme: dark)");
    expect(beforeSupports).toContain('[data-theme="dark"]');

    const supportsBlock = css.slice(supportsIndex);
    expect(supportsBlock).toContain("light-dark(");
  });
});

describe("trang báo lỗi an toàn với CSP", () => {
  it("có đủ error.tsx và global-error.tsx, không dùng inline style", () => {
    const errorPage = readFileSync(path.join(APP_DIR, "error.tsx"), "utf8");
    const globalErrorPage = readFileSync(path.join(APP_DIR, "global-error.tsx"), "utf8");

    expect(errorPage).not.toMatch(/\bstyle=/);
    expect(globalErrorPage).not.toMatch(/\bstyle=/);
    expect(errorPage).toContain('role="alert"');
    expect(globalErrorPage).toContain('role="alert"');
    expect(globalErrorPage).toContain("<html");
    expect(globalErrorPage).toContain("<body");
    expect(globalErrorPage).not.toContain("next/link");
  });
});
