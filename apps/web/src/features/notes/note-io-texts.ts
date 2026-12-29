import type { Locale } from "@/i18n";

export const NOTE_IO_TEXTS = {
  vi: {
    importButton: "Nhập .md/.txt",
    importing: "Đang nhập...",
    importHint: "Chọn file Markdown hoặc văn bản UTF-8 (tối đa 200 KB).",
    exportMd: "Xuất .md",
    exportHtml: "Xuất .html",
    printPdf: "In / PDF",
    exporting: "Đang xuất...",
    exportGroup: "Xuất ghi chú",
    untitled: "Ghi chú không tiêu đề",
    errors: {
      unsupported_type: "Chỉ hỗ trợ file .md, .markdown hoặc .txt.",
      empty_file: "File rỗng, không có nội dung để nhập.",
      too_large: "File vượt quá giới hạn 200 KB của một ghi chú.",
      binary_content: "Nội dung file có dấu hiệu là file nhị phân (PDF/ảnh/ZIP), không phải văn bản thuần.",
      invalid_utf8: "File không phải văn bản UTF-8 hợp lệ.",
      export_failed: "Không thể xuất ghi chú lúc này. Vui lòng thử lại.",
    },
  },
  en: {
    importButton: "Import .md/.txt",
    importing: "Importing...",
    importHint: "Choose a UTF-8 Markdown or text file (max 200 KB).",
    exportMd: "Export .md",
    exportHtml: "Export .html",
    printPdf: "Print / PDF",
    exporting: "Exporting...",
    exportGroup: "Export note",
    untitled: "Untitled note",
    errors: {
      unsupported_type: "Only .md, .markdown, or .txt files are supported.",
      empty_file: "This file is empty and cannot be imported.",
      too_large: "This file exceeds the 200 KB note limit.",
      binary_content: "This file appears to contain binary data (PDF/image/ZIP), not plain text.",
      invalid_utf8: "This file is not valid UTF-8 text.",
      export_failed: "Could not export this note right now. Please try again.",
    },
  },
} as const satisfies Record<
  Locale,
  {
    importButton: string;
    importing: string;
    importHint: string;
    exportMd: string;
    exportHtml: string;
    printPdf: string;
    exporting: string;
    exportGroup: string;
    untitled: string;
    errors: Record<
      "unsupported_type" | "empty_file" | "too_large" | "binary_content" | "invalid_utf8" | "export_failed",
      string
    >;
  }
>;
