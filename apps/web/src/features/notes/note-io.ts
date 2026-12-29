import { safeMarkdownHref } from "@/features/markdown/links";
import type { Locale } from "@/i18n";
import { MAX_NOTE_TITLE, type NoteContent } from "./note-data";

export const MAX_IMPORT_BYTES = 204_800;

const ALLOWED_EXTENSIONS = new Set([".md", ".markdown", ".txt"]);

const BINARY_SIGNATURES: readonly number[][] = [
  [0x25, 0x50, 0x44, 0x46, 0x2d], // %PDF-
  [0x89, 0x50, 0x4e, 0x47], // PNG
  [0xff, 0xd8, 0xff], // JPEG
  [0x47, 0x49, 0x46, 0x38], // GIF8
  [0x50, 0x4b, 0x03, 0x04], // ZIP / DOCX
  [0x50, 0x4b, 0x05, 0x06], // empty ZIP
];

export type NoteImportErrorCode =
  | "unsupported_type"
  | "empty_file"
  | "too_large"
  | "binary_content"
  | "invalid_utf8";

export type ParsedNoteImport =
  | { ok: true; title: string; contentMd: string }
  | { ok: false; error: NoteImportErrorCode };

function hasAllowedExtension(fileName: string): boolean {
  const dot = fileName.lastIndexOf(".");
  if (dot < 0) return false;
  return ALLOWED_EXTENSIONS.has(fileName.slice(dot).toLowerCase());
}

function hasBinarySignature(bytes: Uint8Array): boolean {
  for (const sig of BINARY_SIGNATURES) {
    if (bytes.byteLength >= sig.length && sig.every((value, index) => bytes[index] === value)) {
      return true;
    }
  }
  return bytes.includes(0x00);
}

function sanitizeBaseName(fileName: string): string {
  const leaf = fileName.split(/[\\/]/).pop() ?? fileName;
  const dot = leaf.lastIndexOf(".");
  const base = dot > 0 ? leaf.slice(0, dot) : leaf;
  return base.replace(/[\r\n\t]+/g, " ").trim().slice(0, MAX_NOTE_TITLE);
}

function extractTitle(contentMd: string, fileName: string): string {
  for (const line of contentMd.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const heading = /^#\s+(.+)$/.exec(trimmed);
    if (heading?.[1]) {
      return heading[1].replace(/\s+#+\s*$/, "").trim().slice(0, MAX_NOTE_TITLE);
    }
    break;
  }
  return sanitizeBaseName(fileName);
}

/** Kiểm tra đuôi, chữ ký nhị phân (BR-07), UTF-8 nghiêm ngặt và giới hạn 200 KB trước khi nhập ghi chú. */
export function parseImportedTextFile(fileName: string, bytes: Uint8Array): ParsedNoteImport {
  if (!hasAllowedExtension(fileName)) {
    return { ok: false, error: "unsupported_type" };
  }
  if (bytes.byteLength === 0) {
    return { ok: false, error: "empty_file" };
  }
  if (bytes.byteLength > MAX_IMPORT_BYTES) {
    return { ok: false, error: "too_large" };
  }
  if (hasBinarySignature(bytes)) {
    return { ok: false, error: "binary_content" };
  }

  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, error: "invalid_utf8" };
  }

  const normalized = decoded.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  if (!normalized.trim()) {
    return { ok: false, error: "empty_file" };
  }

  return {
    ok: true,
    title: extractTitle(normalized, fileName),
    contentMd: normalized,
  };
}

export function buildNoteMarkdownExport(note: Pick<NoteContent, "title" | "contentMd">): string {
  const title = note.title.trim();
  const body = note.contentMd.replace(/\r\n/g, "\n");
  if (!title) return body;
  if (/^#\s+/.test(body.trimStart())) return body;
  return body.trim() ? `# ${title}\n\n${body}` : `# ${title}\n`;
}

export function safeExportFilename(title: string, ext: "md" | "html"): string {
  const cleaned = title
    .trim()
    .toLowerCase()
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
  return `${cleaned || "learnops-note"}.${ext}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInlineMarkdown(raw: string): string {
  // Thoát HTML toàn bộ trước rồi mới chèn thẻ định dạng an toàn.
  const tokens: string[] = [];
  const placeholder = (html: string) => {
    const id = tokens.push(html) - 1;
    return `\u0001${id}\u0002`;
  };

  let out = raw;
  out = out.replace(/`([^`\n]+)`/g, (_m, code: string) => placeholder(`<code>${escapeHtml(code)}</code>`));
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, href: string) => {
    const safe = safeMarkdownHref(href);
    return safe
      ? placeholder(`<a href="${escapeHtml(safe)}" rel="noopener noreferrer nofollow">${escapeHtml(label)}</a>`)
      : escapeHtml(label);
  });
  out = escapeHtml(out);
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
  return out.replace(/\u0001(\d+)\u0002/g, (_m, index: string) => tokens[Number(index)] ?? "");
}

function markdownToSafeHtml(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: string[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let listType: "ul" | "ol" | null = null;
  let quoteLines: string[] = [];

  const flushList = () => {
    if (!listType) return;
    blocks.push(`</${listType}>`);
    listType = null;
  };
  const flushQuote = () => {
    if (quoteLines.length === 0) return;
    blocks.push(`<blockquote>${quoteLines.map((line) => `<p>${renderInlineMarkdown(line)}</p>`).join("")}</blockquote>`);
    quoteLines = [];
  };

  for (const rawLine of lines) {
    if (rawLine.trimStart().startsWith("```")) {
      flushList();
      flushQuote();
      if (inCode) {
        blocks.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeLines.push(rawLine);
      continue;
    }

    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      flushQuote();
      continue;
    }

    const heading = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (heading?.[1] && heading[2]) {
      flushList();
      flushQuote();
      const level = heading[1].length;
      blocks.push(`<h${level}>${renderInlineMarkdown(heading[2])}</h${level}>`);
      continue;
    }

    const quote = /^>\s?(.*)$/.exec(trimmed);
    if (quote) {
      flushList();
      quoteLines.push(quote[1] ?? "");
      continue;
    }
    flushQuote();

    const unordered = /^[-*+]\s+(.+)$/.exec(trimmed);
    if (unordered?.[1]) {
      if (listType !== "ul") {
        flushList();
        blocks.push("<ul>");
        listType = "ul";
      }
      blocks.push(`<li>${renderInlineMarkdown(unordered[1])}</li>`);
      continue;
    }

    const ordered = /^\d+\.\s+(.+)$/.exec(trimmed);
    if (ordered?.[1]) {
      if (listType !== "ol") {
        flushList();
        blocks.push("<ol>");
        listType = "ol";
      }
      blocks.push(`<li>${renderInlineMarkdown(ordered[1])}</li>`);
      continue;
    }

    flushList();
    blocks.push(`<p>${renderInlineMarkdown(trimmed)}</p>`);
  }

  if (inCode) {
    blocks.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
  }
  flushList();
  flushQuote();
  return blocks.join("\n");
}

/** Xuất ghi chú thành tài liệu HTML5 tự chứa, đã thoát mọi HTML thô và sẵn sàng in PDF (FR-07). */
export function buildNoteHtmlExport(note: Pick<NoteContent, "title" | "contentMd">, locale: Locale): string {
  const markdown = buildNoteMarkdownExport(note);
  const pageTitle = escapeHtml(note.title.trim() || "LearnOps Note");
  const bodyHtml = markdownToSafeHtml(markdown);
  const lang = locale === "en" ? "en" : "vi";
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${pageTitle}</title>
<style>
  :root { color-scheme: light dark; }
  body {
    max-width: 72ch;
    margin: 2.5rem auto;
    padding: 0 1.25rem;
    font: 400 16px/1.65 system-ui, -apple-system, sans-serif;
    color: #17123a;
    background: #fff;
  }
  h1, h2, h3, h4 { line-height: 1.25; margin: 1.5em 0 0.5em; }
  pre {
    background: #f3f6f3;
    border: 1px solid #b3bdba;
    border-radius: 8px;
    padding: 0.9rem 1rem;
    overflow-x: auto;
  }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; }
  blockquote {
    margin: 1rem 0;
    padding: 0.25rem 0 0.25rem 1rem;
    border-left: 3px solid #3a32e0;
    color: #4b4766;
  }
  a { color: #3a32e0; }
  @media print { body { margin: 0; color: #000; background: #fff; } a { color: #000; } }
</style>
</head>
<body>
<main>
${bodyHtml}
</main>
</body>
</html>
`;
}

export function downloadTextFile(fileName: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
