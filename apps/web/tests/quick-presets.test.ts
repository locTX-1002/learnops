import { describe, expect, it } from "vitest";
import { cleanPastedError, suggestTags } from "@/features/error-logs/error-paste";
import { applyMarkdownAction, insertMarkdownTemplate } from "@/features/markdown/markdown-edit";

describe("bấm thay vì gõ ở ghi chú và nhật ký lỗi", () => {
  it("chèn danh sách việc và bảng đúng chỗ", () => {
    expect(applyMarkdownAction("task 1\ntask 2", 0, 13, "checklist", "vi").value).toBe("- [ ] task 1\n- [ ] task 2");
    expect(applyMarkdownAction("", 0, 0, "table", "vi").value).toContain("| Cột A | Cột B |");
    expect(applyMarkdownAction("Intro", 5, 5, "table", "en").value).toContain("\n| Column A | Column B |");
  });

  it("mẫu ghi chú không đè chữ cũ và đặt con trỏ vào chỗ trống đầu tiên", () => {
    const { value, selectionStart } = insertMarkdownTemplate("", "summary", "vi");
    expect(value.slice(0, selectionStart)).toBe("## Ý chính\n- ");
    expect(insertMarkdownTemplate("Chữ cũ", "checklist", "vi").value.startsWith("Chữ cũ\n\n## Ôn tập")).toBe(true);
  });

  it.each([
    ["Host=db;Username=app;Password=hunter22;Port=5432", "hunter22"],
    ['{"password": "co dau cach"}', "co dau cach"],
    ["postgres://app:p@ss@db:5432/x refused", "p@ss"],
    ["Authorization: Bearer abcdefgh12345678", "abcdefgh12345678"],
    ["jwt eyJhbGciOi.eyJzdWIi.c2lnbmF0", "eyJzdWIi"],
    ["API_KEY=abc123def", "abc123def"],
    ["-----BEGIN PRIVATE KEY-----\nMIIabc\n-----END PRIVATE KEY-----", "MIIabc"],
  ])("che bí mật trong lỗi: %s", (raw, secret) => {
    const { text, masked } = cleanPastedError(raw);
    expect(masked).toBe(true);
    expect(text).not.toContain(secret);
  });

  it("lỗi thường thì giữ nguyên chữ, chỉ bỏ khoảng trắng thừa", () => {
    const raw = "\r\nerror CS0103: The name 'x' does not exist\r\n  at Program.cs:12\r\n";
    expect(cleanPastedError(raw)).toEqual({
      text: "error CS0103: The name 'x' does not exist\n  at Program.cs:12",
      masked: false,
    });
  });

  it("gợi ý tag từ chính lỗi, rồi tag hay dùng; bỏ tag đã chọn; tối đa 5", () => {
    expect(suggestTags('Npgsql.PostgresException: violates foreign key', ["erd", "sql"], [])).toEqual(["sql", "erd"]);
    expect(suggestTags("docker build hỏng", ["a", "b", "c", "d", "e"], ["docker"])).toEqual(["a", "b", "c", "d", "e"]);
    expect(suggestTags("Nhầm 了 với 过", [], [])).toEqual([]);
  });
});
