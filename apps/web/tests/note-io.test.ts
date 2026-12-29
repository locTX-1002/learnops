import { describe, expect, it } from "vitest";
import { buildNoteHtmlExport } from "@/features/notes/note-html";
import {
  buildNoteMarkdownExport,
  MAX_IMPORT_BYTES,
  parseImportedTextFile,
  safeExportFilename,
} from "@/features/notes/note-io";

const enc = (value: string) => new TextEncoder().encode(value);

describe("nhập và xuất ghi chú (FR-06/FR-07)", () => {
  it("nhập file .md hợp lệ và tách tiêu đề từ heading đầu tiên", () => {
    const result = parseImportedTextFile("draft.md", enc("# Học EF Core\n\nNội dung **quan trọng**."));
    expect(result).toEqual({
      ok: true,
      title: "Học EF Core",
      contentMd: "# Học EF Core\n\nNội dung **quan trọng**.",
    });
  });

  it("nhập file .txt không có heading thì lấy tên file làm tiêu đề", () => {
    const result = parseImportedTextFile("ghi-chu-sql.txt", enc("SELECT 1;"));
    expect(result).toEqual({
      ok: true,
      title: "ghi-chu-sql",
      contentMd: "SELECT 1;",
    });
  });

  it("từ chối đuôi lạ, file rỗng, quá 200 KB, file nhị phân giả mạo và UTF-8 lỗi (BR-07)", () => {
    expect(parseImportedTextFile("doc.pdf", enc("hello"))).toEqual({ ok: false, error: "unsupported_type" });
    expect(parseImportedTextFile("empty.md", new Uint8Array())).toEqual({ ok: false, error: "empty_file" });
    expect(parseImportedTextFile("blank.md", enc("   \n\t  "))).toEqual({ ok: false, error: "empty_file" });
    expect(parseImportedTextFile("big.md", new Uint8Array(MAX_IMPORT_BYTES + 1).fill(0x61))).toEqual({
      ok: false,
      error: "too_large",
    });

    const fakePdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    expect(parseImportedTextFile("fake.md", fakePdf)).toEqual({ ok: false, error: "binary_content" });

    const fakePng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(parseImportedTextFile("image.txt", fakePng)).toEqual({ ok: false, error: "binary_content" });

    const withNul = new Uint8Array([0x61, 0x00, 0x62]);
    expect(parseImportedTextFile("nul.md", withNul)).toEqual({ ok: false, error: "binary_content" });

    const badUtf8 = new Uint8Array([0xc3, 0x28]);
    expect(parseImportedTextFile("bad.md", badUtf8)).toEqual({ ok: false, error: "invalid_utf8" });
  });

  it("xuất Markdown giữ heading và không lặp tiêu đề", () => {
    expect(buildNoteMarkdownExport({ title: "PostgreSQL", contentMd: "Index B-tree" })).toBe(
      "# PostgreSQL\n\nIndex B-tree",
    );
    expect(buildNoteMarkdownExport({ title: "PostgreSQL", contentMd: "# PostgreSQL\n\nIndex B-tree" })).toBe(
      "# PostgreSQL\n\nIndex B-tree",
    );
  });

  it("xuất HTML thoát toàn bộ thẻ độc hại và lọc link javascript:", async () => {
    const html = await buildNoteHtmlExport(
      {
        title: '<script>alert(1)</script>',
        contentMd: 'Xin chào <img src=x onerror=alert(1)> [bad](javascript:alert(1)) [ok](https://learnops.test)',
      },
      "vi",
    );
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("javascript:");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain('href="https://learnops.test/"');
  });

  it("tiêu đề khác heading đầu thì giữ cả hai, không nuốt mất tiêu đề", () => {
    expect(buildNoteMarkdownExport({ title: "Tuần 3", contentMd: "# Index\n\nx" })).toBe("# Tuần 3\n\n# Index\n\nx");
  });

  it("xuất HTML giữ bảng, danh sách lồng nhau và khối code (FR-07)", async () => {
    const contentMd = "| A | B |\n| --- | --- |\n| 1 | 2 |\n\n- cha\n  - con\n\n```sql\nSELECT 1 < 2;\n```";
    const html = await buildNoteHtmlExport({ title: "Bảng", contentMd }, "vi");
    expect(html).toContain("<td>1</td>");
    expect(html).toMatch(/<li>cha\s*<ul>\s*<li>con<\/li>/);
    expect(html).toContain("SELECT 1 &lt; 2;");
    expect(html).toContain("<h1>Bảng</h1>");
  });

  it("làm sạch tên file xuất", () => {
    expect(safeExportFilename('Bài 1: ASP.NET / Core?', "md")).toBe("bài-1-asp.net-core.md");
    expect(safeExportFilename("   ", "html")).toBe("learnops-note.html");
  });
});
