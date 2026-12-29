import type { Locale } from "@/i18n";

export const MARKDOWN_TEXTS = {
  vi: {
    copy: "Chép",
    copied: "Đã chép",
    copyFailed: "Không chép được",
    codeBlock: "Khối code",
    toolbar: "Định dạng chữ",
    heading: "Tiêu đề",
    bold: "Đậm",
    italic: "Nghiêng",
    inlineCode: "Code trong dòng",
    codeBlockInsert: "Khối code",
    link: "Liên kết",
    list: "Danh sách",
    sampleHeading: "Tiêu đề",
    sampleBold: "chữ đậm",
    sampleItalic: "chữ nghiêng",
    sampleCode: "code",
    sampleBlock: "code",
    sampleLink: "mô tả",
    sampleList: "mục",
  },
  en: {
    copy: "Copy",
    copied: "Copied",
    copyFailed: "Copy failed",
    codeBlock: "Code block",
    toolbar: "Markdown formatting",
    heading: "Heading",
    bold: "Bold",
    italic: "Italic",
    inlineCode: "Inline code",
    codeBlockInsert: "Code block",
    link: "Link",
    list: "List",
    sampleHeading: "Heading",
    sampleBold: "bold text",
    sampleItalic: "italic text",
    sampleCode: "code",
    sampleBlock: "code",
    sampleLink: "label",
    sampleList: "item",
  },
} as const satisfies Record<Locale, Record<string, string>>;

export type MarkdownTextKey = keyof typeof MARKDOWN_TEXTS.vi;

export function mdText(locale: Locale, key: MarkdownTextKey): string {
  return MARKDOWN_TEXTS[locale][key];
}
