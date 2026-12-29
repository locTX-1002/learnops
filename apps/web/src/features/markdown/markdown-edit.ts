import type { Locale } from "@/i18n";
import { mdText } from "./markdown-texts";

export type MarkdownAction = "bold" | "italic" | "code" | "codeblock" | "link" | "list" | "checklist" | "table" | "heading";

export type NoteTemplateId = "summary" | "checklist" | "compare";

export interface EditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

function wrapInline(value: string, start: number, end: number, open: string, close: string, sample: string): EditResult {
  const selected = value.slice(start, end);
  const inner = selected || sample;
  const replacement = `${open}${inner}${close}`;
  return {
    value: value.slice(0, start) + replacement + value.slice(end),
    selectionStart: start + open.length,
    selectionEnd: start + open.length + inner.length,
  };
}

function prefixLines(value: string, start: number, end: number, prefix: string, sample: string): EditResult {
  const lineStart = value.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
  const nextBreak = value.indexOf("\n", end);
  const lineEnd = nextBreak === -1 ? value.length : nextBreak;
  const block = value.slice(lineStart, lineEnd);

  if (!block && start === end) {
    const replacement = `${prefix}${sample}`;
    return {
      value: value.slice(0, lineStart) + replacement + value.slice(lineEnd),
      selectionStart: lineStart + prefix.length,
      selectionEnd: lineStart + replacement.length,
    };
  }

  const replaced = block
    .split("\n")
    .map((line) => (line.startsWith(prefix) ? line : `${prefix}${line}`))
    .join("\n");
  return {
    value: value.slice(0, lineStart) + replaced + value.slice(lineEnd),
    selectionStart: lineStart,
    selectionEnd: lineStart + replaced.length,
  };
}

/** Chèn hoặc bọc cú pháp markdown quanh vùng đang chọn trong textarea. */
export function applyMarkdownAction(
  value: string,
  rawStart: number,
  rawEnd: number,
  action: MarkdownAction,
  locale: Locale = "vi",
): EditResult {
  const start = Math.max(0, Math.min(rawStart, value.length));
  const end = Math.max(start, Math.min(rawEnd, value.length));

  switch (action) {
    case "bold":
      return wrapInline(value, start, end, "**", "**", mdText(locale, "sampleBold"));
    case "italic":
      return wrapInline(value, start, end, "*", "*", mdText(locale, "sampleItalic"));
    case "code":
      return wrapInline(value, start, end, "`", "`", mdText(locale, "sampleCode"));
    case "codeblock": {
      const selected = value.slice(start, end) || mdText(locale, "sampleBlock");
      const lead = start > 0 && value[start - 1] !== "\n" ? "\n" : "";
      const tail = end < value.length && value[end] !== "\n" ? "\n" : "";
      const open = `${lead}\`\`\`\n`;
      const replacement = `${open}${selected}\n\`\`\`${tail}`;
      return {
        value: value.slice(0, start) + replacement + value.slice(end),
        selectionStart: start + open.length,
        selectionEnd: start + open.length + selected.length,
      };
    }
    case "link": {
      const label = value.slice(start, end) || mdText(locale, "sampleLink");
      const url = "https://";
      const prefix = `[${label}](`;
      const replacement = `${prefix}${url})`;
      return {
        value: value.slice(0, start) + replacement + value.slice(end),
        selectionStart: start + prefix.length,
        selectionEnd: start + prefix.length + url.length,
      };
    }
    case "list":
      return prefixLines(value, start, end, "- ", mdText(locale, "sampleList"));
    case "checklist":
      return prefixLines(value, start, end, "- [ ] ", mdText(locale, "sampleChecklist"));
    case "table": {
      const lead = start > 0 && value[start - 1] !== "\n" ? "\n" : "";
      const tail = end < value.length && value[end] !== "\n" ? "\n" : "";
      const table =
        locale === "en"
          ? "| Column A | Column B |\n| --- | --- |\n| Value 1 | Value 2 |"
          : "| Cột A | Cột B |\n| --- | --- |\n| Giá trị 1 | Giá trị 2 |";
      const replacement = `${lead}${table}${tail}`;
      return {
        value: value.slice(0, start) + replacement + value.slice(end),
        selectionStart: start + replacement.length,
        selectionEnd: start + replacement.length,
      };
    }
    case "heading":
      return prefixLines(value, start, end, "## ", mdText(locale, "sampleHeading"));
  }
}

const NOTE_TEMPLATES: Record<Locale, Record<NoteTemplateId, string>> = {
  vi: {
    summary: "## Ý chính\n- \n\n## Ví dụ\n- \n\n## Chỗ chưa hiểu\n- ",
    checklist: "## Ôn tập\n- [ ] Giải thích lại được bằng lời của mình\n- [ ] Tự làm lại một ví dụ ngắn\n- [ ] Ghi lại lỗi hay gặp\n- [ ] Làm lại mà không nhìn tài liệu",
    compare: "## So sánh\n\n| Tiêu chí | Cách 1 | Cách 2 |\n| --- | --- | --- |\n| Ưu điểm | | |\n| Nhược điểm | | |\n| Khi nào dùng | | |",
  },
  en: {
    summary: "## Key takeaways\n- \n\n## Example\n- \n\n## Still unclear\n- ",
    checklist: "## Review checklist\n- [ ] Understand the core concept\n- [ ] Reproduce a minimal example\n- [ ] Note common pitfalls\n- [ ] Self-test without notes",
    compare: "## Comparison\n\n| Criteria | Option A | Option B |\n| --- | --- | --- |\n| Pros | | |\n| Cons | | |\n| When to use | | |",
  },
};

/** Chèn mẫu ghi chú 1 chạm: trống thì điền thẳng, đã có chữ thì nối ở cuối để không mất nội dung cũ. */
export function insertMarkdownTemplate(value: string, templateId: NoteTemplateId, locale: Locale = "vi"): EditResult {
  const template = NOTE_TEMPLATES[locale][templateId];
  const next = value.trim() === "" ? template : `${value.trimEnd()}\n\n${template}`;
  // Đặt con trỏ vào chỗ trống đầu tiên của mẫu để gõ được ngay.
  const start = next.length - template.length;
  const gap = /^- $/m.exec(template);
  const cursor = gap ? start + gap.index + gap[0].length : next.length;
  return { value: next, selectionStart: cursor, selectionEnd: cursor };
}

/** Phím tắt markdown trong textarea. Không chặn Tab để giữ chuẩn điều hướng bàn phím WCAG 2.1.2. */
export function shortcutToAction(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}): MarkdownAction | null {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey) return null;
  switch (event.key.toLowerCase()) {
    case "b":
      return "bold";
    case "i":
      return "italic";
    case "e":
      return "code";
    default:
      return null;
  }
}
