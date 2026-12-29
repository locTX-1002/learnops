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

/** Nội dung đã mở đầu bằng chính tiêu đề thì không chèn thêm lần nữa. */
export function startsWithTitle({ title, contentMd }: Pick<NoteContent, "title" | "contentMd">): boolean {
  const heading = /^#\s+(.+?)(?:\s+#+)?\s*$/m.exec(contentMd.trimStart().split(/\r?\n/, 1)[0] ?? "");
  return heading?.[1]?.trim() === title.trim();
}

export function buildNoteMarkdownExport(note: Pick<NoteContent, "title" | "contentMd">): string {
  const title = note.title.trim();
  const body = note.contentMd.replace(/\r\n/g, "\n");
  if (!title || startsWithTitle(note)) return body;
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

export function downloadTextFile(fileName: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Thu hồi ngay thì Safari có thể chưa kịp đọc file.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
