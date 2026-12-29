import type { Locale } from "@/i18n";

export const NOTE_IO_TEXTS = {
  vi: {
    importButton: "Nhập từ file",
    importing: "Đang nhập...",
    importHint: "Chọn file .md hoặc .txt, tối đa 200 KB",
    exportMd: "Markdown (.md)",
    exportHtml: "Trang web (.html)",
    printPdf: "In hoặc lưu PDF",
    exporting: "Đang chuẩn bị",
    exportGroup: "Tải về ghi chú này",
    download: "Tải về",
    untitled: "Ghi chú không tiêu đề",
    errors: {
      unsupported_type: "Hiện chỉ nhập được file .md, .markdown và .txt.",
      empty_file: "File này không có chữ nào để nhập.",
      too_large: "File lớn hơn 200 KB nên không vừa một ghi chú. Bạn thử tách nhỏ ra nhé.",
      binary_content: "File này thật ra là PDF, ảnh hoặc file nén, không phải văn bản.",
      invalid_utf8: "Không đọc được chữ trong file. Bạn lưu lại file với bảng mã UTF-8 rồi thử lại.",
      export_failed: "Chưa tải được ghi chú. Bạn thử lại nhé.",
    },
  },
  en: {
    importButton: "Import a file",
    importing: "Importing...",
    importHint: "Choose a UTF-8 Markdown or text file (max 200 KB).",
    exportMd: "Markdown (.md)",
    exportHtml: "Web page (.html)",
    printPdf: "Print or save as PDF",
    exporting: "Exporting...",
    exportGroup: "Download this note",
    download: "Download",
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
    download: string;
    untitled: string;
    errors: Record<
      "unsupported_type" | "empty_file" | "too_large" | "binary_content" | "invalid_utf8" | "export_failed",
      string
    >;
  }
>;
