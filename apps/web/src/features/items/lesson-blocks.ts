import { splitAnswers, splitGoal, splitOpening, splitVideo, type LessonVideoInfo } from "./lesson-guide";

export interface MarkdownBlock {
  id: string;
  markdown: string;
  isHeading: boolean;
  normalized: string;
}

export interface LessonSectionBlocks {
  video: LessonVideoInfo | null;
  opening: MarkdownBlock[];
  rest: MarkdownBlock[];
  goal: MarkdownBlock | null;
  beforeAnswers: MarkdownBlock[];
  answers: string;
  afterAnswers: MarkdownBlock[];
  all: MarkdownBlock[];
}

const FENCE_OPEN = /^(`{3,}|~{3,})/;
const HEADING_ONLY = /^#{1,6}[ \t]+/;

/** Bỏ ký hiệu markdown phổ biến để so khớp câu trích với chữ người đọc thấy trên màn hình. */
export function stripMarkdownForMatch(markdown: string): string {
  return markdown
    .replace(/^```[^\n]*\n?|\n?```$/gm, " ")
    .replace(/^~~~[^\n]*\n?|\n?~~~$/gm, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^[ \t]*#{1,6}[ \t]+/gm, "")
    .replace(/^[ \t]*>[ \t]?/gm, "")
    .replace(/^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/gm, "")
    .replace(/[`*_~]+/g, "")
    .replace(/\|/g, " ");
}

/** Chuẩn hóa chữ để so khớp không phụ thuộc khoảng trắng thừa hay hoa thường. */
export function normalizeMatchText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Tách markdown thành các khối cấp trên (giữ nguyên khối code có dòng trống bên trong). */
export function splitMarkdownBlocks(source: string, prefix: string): MarkdownBlock[] {
  if (!source.trim()) return [];
  const lines = source.split(/\r?\n/);
  const rawBlocks: string[] = [];
  let buffer: string[] = [];
  let fenceChar = "";
  let fenceLen = 0;

  const flush = () => {
    const joined = buffer.join("\n").trim();
    if (joined) rawBlocks.push(joined);
    buffer = [];
  };

  for (const line of lines) {
    if (fenceChar) {
      buffer.push(line);
      const closeRe = new RegExp(`^${fenceChar}{${fenceLen},}[ \\t]*$`);
      if (closeRe.test(line.trim())) {
        fenceChar = "";
        fenceLen = 0;
        flush();
      }
      continue;
    }

    const fenceMatch = FENCE_OPEN.exec(line.trimStart());
    if (fenceMatch) {
      flush();
      fenceChar = fenceMatch[1]![0]!;
      fenceLen = fenceMatch[1]!.length;
      buffer.push(line);
      continue;
    }

    if (line.trim() === "") {
      flush();
      continue;
    }

    if (HEADING_ONLY.test(line.trimStart())) {
      flush();
      rawBlocks.push(line);
      continue;
    }

    buffer.push(line);
  }
  flush();

  return rawBlocks.map((markdown, index) => ({
    id: `${prefix}-${index}`,
    markdown,
    isHeading: HEADING_ONLY.test(markdown.trimStart()) && !markdown.includes("\n"),
    normalized: normalizeMatchText(stripMarkdownForMatch(markdown)),
  }));
}

/** Tách bài giảng thành cùng bộ khối cho cả phần hiển thị lẫn bộ gắn mẩu giấy ở lề. */
export function buildLessonSectionBlocks(descriptionMd: string): LessonSectionBlocks {
  const { video, markdown } = splitVideo(descriptionMd);
  const guide = splitGoal(markdown);
  const check = splitAnswers(guide.after);
  const lead = video ? splitOpening(guide.before) : { opening: guide.before, rest: "" };

  const opening = splitMarkdownBlocks(lead.opening, "open");
  const rest = splitMarkdownBlocks(lead.rest, "rest");
  const goal: MarkdownBlock | null = guide.goal
    ? {
        id: "b-goal",
        markdown: guide.goal,
        isHeading: false,
        normalized: normalizeMatchText(stripMarkdownForMatch(guide.goal)),
      }
    : null;
  const beforeAnswers = splitMarkdownBlocks(check.before, "body");
  const afterAnswers = splitMarkdownBlocks(check.after, "after");

  return {
    video,
    opening,
    rest,
    goal,
    beforeAnswers,
    answers: check.answers,
    afterAnswers,
    all: [...opening, ...rest, ...(goal ? [goal] : []), ...beforeAnswers, ...afterAnswers],
  };
}

/** Tách khối trích dẫn mở đầu "> ..." ra khỏi nội dung markdown. */
export function extractLeadingQuote(markdown: string): { quote: string; body: string } | null {
  const lines = markdown.replace(/^\s+/, "").split(/\r?\n/);
  const quoteLines: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const match = /^>[ \t]?(.*)$/.exec(lines[index]!);
    if (!match) break;
    quoteLines.push(match[1]!);
    index += 1;
  }

  if (quoteLines.length === 0) return null;
  const quote = quoteLines.join("\n").trim();
  if (!quote) return null;
  const body = lines.slice(index).join("\n").trim();
  return { quote, body };
}

/** Gói câu trích thành khối "> ..." ở đầu nội dung markdown. */
export function formatQuotedMarkdown(quote: string, body: string): string {
  const cleanQuote = quote.trim();
  const cleanBody = body.trim();
  if (!cleanQuote) return cleanBody;
  const quoted = cleanQuote
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `> ${line.trim()}` : ">"))
    .join("\n");
  return cleanBody ? `${quoted}\n\n${cleanBody}` : quoted;
}

/** Tìm đoạn văn khớp với câu trích dẫn; không khớp thì trả null (chỉ hiện trong Sổ bài này). */
export function matchQuoteToBlock(quote: string, blocks: readonly MarkdownBlock[]): string | null {
  const clean = normalizeMatchText(quote);
  if (clean.length < 3) return null;
  const candidates = blocks.filter((block) => !block.isHeading && block.normalized.length > 0);

  const exact = candidates.find((block) => block.normalized.includes(clean));
  if (exact) return exact.id;

  // Nếu người dùng bôi đen qua nhiều dòng/đoạn, thử khớp dòng đầu hoặc 40 ký tự đầu.
  const firstLine = normalizeMatchText(quote.split(/\r?\n/)[0] ?? "");
  if (firstLine.length >= 6) {
    const lineMatch = candidates.find((block) => block.normalized.includes(firstLine));
    if (lineMatch) return lineMatch.id;
  }

  const head = clean.slice(0, 40).trim();
  if (head.length >= 10) {
    const headMatch = candidates.find((block) => block.normalized.includes(head));
    if (headMatch) return headMatch.id;
  }

  return null;
}

/** Lấy vài chữ đầu sạch markdown để hiện trong mẩu giấy ở lề và Sổ bài này. */
export function extractSnippet(text: string, maxLen = 96): string {
  const cleaned = stripMarkdownForMatch(text).replace(/\s+/g, " ").trim();
  if (cleaned.length <= maxLen) return cleaned;
  const cut = cleaned.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > maxLen * 0.5 ? cut.slice(0, lastSpace) : cut).trim()}...`;
}
