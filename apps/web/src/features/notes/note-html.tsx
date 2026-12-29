import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { safeMarkdownHref } from "@/features/markdown/links";
import type { Locale } from "@/i18n";
import type { NoteContent } from "./note-data";
import { startsWithTitle } from "./note-io";

type NoteText = Pick<NoteContent, "title" | "contentMd">;

const COMPONENTS: Components = {
  a: ({ href, children }) => {
    const safe = safeMarkdownHref(href);
    return safe ? (
      <a href={safe} rel="noopener noreferrer nofollow">
        {children}
      </a>
    ) : (
      <>{children}</>
    );
  },
  // Ảnh ngoài để lộ địa chỉ IP người đọc cho trang chứa ảnh, nên chỉ giữ chữ thay thế.
  img: ({ alt }) => <>{alt}</>,
};

/** Ghi chú để in hoặc xuất: cùng bộ đọc markdown với app nên có đủ bảng, danh sách lồng nhau; HTML nhúng bị bỏ. */
export function NoteDocument({ note }: { note: NoteText }) {
  const title = note.title.trim();
  return (
    <>
      {title && !startsWithTitle(note) && <h1>{title}</h1>}
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={COMPONENTS} skipHtml>
        {note.contentMd}
      </ReactMarkdown>
    </>
  );
}

const STYLE = `
  :root {
    --ground: #eceeeb;
    --surface: #ffffff;
    --ink: #1b1d1c;
    --ink-soft: #50565a;
    --line: #b7bcb7;
    --accent: #1b1d1c;
  }
  body {
    max-width: 72ch;
    margin: 2.5rem auto;
    padding: 0 1.25rem;
    font: 400 16px/1.65 system-ui, -apple-system, sans-serif;
    color: var(--ink);
    background: var(--surface);
  }
  h1, h2, h3, h4 { line-height: 1.25; margin: 1.5em 0 0.5em; }
  pre {
    background: var(--ground);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 0.9rem 1rem;
    overflow-x: auto;
  }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.92em; }
  blockquote {
    margin: 1rem 0;
    padding: 0.25rem 0 0.25rem 1rem;
    border-left: 3px solid var(--accent);
    color: var(--ink-soft);
  }
  a { color: var(--accent); }
  table { border-collapse: collapse; }
  th, td { border: 1px solid var(--line); padding: 0.4rem 0.7rem; text-align: left; }
  @media print { body { margin: 0; color: #000; background: #fff; } a { color: #000; } }
`;

/** Tài liệu HTML5 tự chứa (FR-07). */
export async function buildNoteHtmlExport(note: NoteText, locale: Locale): Promise<string> {
  // Chỉ tải bộ dựng khi bấm xuất, để trang ghi chú không nặng thêm.
  const { renderToStaticMarkup } = await import("react-dom/server");
  const title = renderToStaticMarkup(<title>{note.title.trim() || "LearnOps"}</title>);
  const body = renderToStaticMarkup(
    <main>
      <NoteDocument note={note} />
    </main>,
  );
  return `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${title}
<style>${STYLE}</style>
</head>
<body>${body}</body>
</html>
`;
}
