import type { Locale } from "@/i18n";
import { mdText } from "./markdown-texts";

export type MarkdownAction = "bold" | "italic" | "code" | "codeblock" | "link" | "list" | "heading";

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
    case "heading":
      return prefixLines(value, start, end, "## ", mdText(locale, "sampleHeading"));
  }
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
