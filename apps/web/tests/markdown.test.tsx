import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { safeMarkdownHref, toResourceUrl } from "@/features/markdown/links";
import { Markdown } from "@/features/markdown/markdown";

const html = (source: string) => renderToStaticMarkup(<Markdown source={source} />);

describe("markdown của người dùng", () => {
  it("TC-24 HTML và script nhúng không thành thẻ thật", () => {
    const out = html('a <img src=x onerror=alert(1)> b\n\n<script>alert(1)</script>\n\n<a href="javascript:alert(1)">c</a>');
    expect(out).not.toMatch(/<img|<script|<a |onerror|javascript:/i);
  });

  it("tiêu đề, bảng, danh sách, khối code vẫn hiện; tiêu đề bắt đầu từ h3", () => {
    const out = html("# Cài đặt\n\n- một\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```\ndocker run\n```");
    for (const part of ["<h3>Cài đặt</h3>", "<li>một</li>", "<td>1</td>", "<code>docker run"]) expect(out).toContain(part);
    expect(out).not.toMatch(/<h[12]/);
  });

  it("TC-109, BR-41 link lạ thành chữ thường, link web mở tab mới không lộ trang gốc", () => {
    expect(html("[x](javascript:alert(1)) [y](data:text/html,1) [z](/noi-bo)")).not.toContain("<a");
    expect(html("[docs](https://docs.docker.com)")).toContain(
      '<a href="https://docs.docker.com/" rel="noopener noreferrer nofollow" target="_blank">docs</a>',
    );
  });

  it("ảnh ngoài chỉ hiện chữ thay thế", () => {
    expect(html("![sơ đồ](https://theo-doi.test/a.png)")).toBe('<div class="markdown"><p>sơ đồ</p></div>');
  });
});

describe("link", () => {
  it.each([
    ["https://a.test/x", "https://a.test/x"],
    ["mailto:a@b.test", "mailto:a@b.test"],
    ["JaVaScRiPt:alert(1)", null],
    ["java\nscript:alert(1)", null],
    ["//a.test", null],
    [undefined, null],
  ])("markdown %j", (href, expected) => expect(safeMarkdownHref(href)).toBe(expected));

  it.each([
    [" docs.docker.com/get ", "https://docs.docker.com/get"],
    ["localhost:3000/a", "https://localhost:3000/a"],
    ["http://a.test", "http://a.test"],
    ["javascript:alert(1)", null],
    ["data:text/html,1", null],
    ["hai từ", null],
    [`https://a.test/${"x".repeat(1985)}`, `https://a.test/${"x".repeat(1985)}`],
    [`https://a.test/${"x".repeat(1986)}`, null],
  ])("tài liệu %#", (text, expected) => expect(toResourceUrl(text)).toBe(expected));
});
