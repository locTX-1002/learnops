import { linesOutsideCode } from "./lesson-phrases";

/** Bài soạn sẵn ghi điều kiện hoàn thành trong một đoạn riêng, mở đầu bằng "Xong khi" hoặc "Done when". */
const GOAL = /^\*\*(?:Xong khi|Done when):\*\*[ \t]*/;

/** Tách đoạn "Xong khi" để làm nổi. Mô tả tự viết không theo mẫu thì giữ nguyên trong `before`. */
export function splitGoal(markdown: string): { before: string; goal: string; after: string } {
  const paragraphs = markdown.split(/\n{2,}/);
  const index = paragraphs.findIndex((paragraph) => GOAL.test(paragraph));
  if (index === -1) return { before: markdown, goal: "", after: "" };
  const goal = paragraphs[index]!.replace(GOAL, "");
  return {
    before: paragraphs.slice(0, index).join("\n\n"),
    goal: goal.charAt(0).toUpperCase() + goal.slice(1),
    after: paragraphs.slice(index + 1).join("\n\n"),
  };
}

const ANSWERS = /^\*\*(?:Đáp án|Answers):\*\*$/;

/** Tách danh sách đáp án thử nhanh để gập lại, người học tự trả lời trước rồi mới mở. */
export function splitAnswers(markdown: string): { before: string; answers: string; after: string } {
  const paragraphs = markdown.split(/\n{2,}/);
  const index = paragraphs.findIndex((paragraph) => ANSWERS.test(paragraph));
  if (index === -1 || index === paragraphs.length - 1) return { before: markdown, answers: "", after: "" };
  return {
    before: paragraphs.slice(0, index).join("\n\n"),
    answers: paragraphs[index + 1]!,
    after: paragraphs.slice(index + 2).join("\n\n"),
  };
}

export interface LessonVideoInfo {
  id: string;
  title: string;
  url: string;
  duration: string;
  language: string;
  note: string;
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const VIDEO_LINE = /^\*\*Video:\*\*[ \t]+\[([^\]]+)\]\(([^)\s]+)\)([^\n]*)$/;
const PAREN_META = /\(([^)]+)\)/;
const HEADING_LINE = /^#{1,6}[ \t]/;

/** Chỉ nhận mã clip 11 ký tự từ đúng https://www.youtube.com/watch?v=... hoặc https://youtu.be/... */
export function extractYouTubeId(rawUrl: string): string | null {
  const url = URL.parse(rawUrl.trim());
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port) return null;
  if (url.hostname === "www.youtube.com") {
    if (url.pathname !== "/watch") return null;
    const ids = url.searchParams.getAll("v");
    return ids.length === 1 && YOUTUBE_ID.test(ids[0]!) ? ids[0]! : null;
  }
  if (url.hostname === "youtu.be") {
    if (!url.pathname.startsWith("/")) return null;
    const id = url.pathname.slice(1);
    return YOUTUBE_ID.test(id) ? id : null;
  }
  return null;
}

/** Tách dòng "**Video:** [tên](link) ..." hợp lệ của YouTube ra khỏi markdown. Link không hợp lệ giữ nguyên. */
export function splitVideo(markdown: string): { video: LessonVideoInfo | null; markdown: string } {
  const paragraphs = markdown.split(/\n{2,}/);
  let matchedIndex = -1;
  let video: LessonVideoInfo | null = null;

  for (let i = 0; i < paragraphs.length; i++) {
    const match = VIDEO_LINE.exec(paragraphs[i]!);
    if (!match) continue;
    const title = match[1]!.trim();
    const id = extractYouTubeId(match[2]!);
    if (!title || !id) continue;

    const rest = match[3]!.trim();
    const paren = PAREN_META.exec(rest);
    let duration = "";
    let language = "";
    let note = "";

    if (paren) {
      const beforeParen = rest.slice(0, paren.index).trim();
      const inside = paren[1]!.trim();
      const afterParen = rest
        .slice(paren.index + paren[0].length)
        .replace(/^[.,;:\s]+/, "")
        .trim();
      const parts = inside
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);
      if (parts.length >= 2) {
        duration = parts[0]!;
        language = parts.slice(1).join(", ");
      } else if (parts.length === 1) {
        if (/\d/.test(parts[0]!)) {
          duration = parts[0]!;
        } else {
          language = parts[0]!;
        }
      }
      note = [beforeParen, afterParen].filter(Boolean).join(". ");
    } else {
      note = rest.replace(/^[.,;:\s]+/, "").trim();
    }

    matchedIndex = i;
    video = {
      id,
      title,
      url: `https://www.youtube.com/watch?v=${id}`,
      duration,
      language,
      note,
    };
    break;
  }

  if (!video || matchedIndex === -1) return { video: null, markdown };
  return {
    video,
    markdown: paragraphs.filter((_, index) => index !== matchedIndex).join("\n\n"),
  };
}

/** Tách đoạn mở đầu để đặt khung video ngay sau đó; nếu mở bằng tiêu đề thì giữ kèm đoạn văn kế tiếp. */
export function splitOpening(markdown: string): { opening: string; rest: string } {
  if (!markdown.trim()) return { opening: "", rest: "" };
  const paragraphs = markdown.split(/\n{2,}/);
  if (
    paragraphs.length >= 2 &&
    HEADING_LINE.test(paragraphs[0]!) &&
    !HEADING_LINE.test(paragraphs[1]!)
  ) {
    return {
      opening: paragraphs.slice(0, 2).join("\n\n"),
      rest: paragraphs.slice(2).join("\n\n"),
    };
  }
  return {
    opening: paragraphs[0]!,
    rest: paragraphs.slice(1).join("\n\n"),
  };
}

export interface CheckQuestion {
  question: string;
  answer: string;
}

const CHECK_HEADING = /^#{1,3} +(?:Thử nhanh|Quick check)\s*$/i;

/** Đọc danh sách đánh số từ dòng `from`, dừng ở đoạn không thuộc danh sách. */
function readNumbered(lines: { line: string; isCode: boolean }[], from: number) {
  const items: string[] = [];
  let at = from;
  for (; at < lines.length; at++) {
    const { line, isCode } = lines[at]!;
    const start = isCode ? null : /^\d+\. +(.*)$/.exec(line);
    if (start) items.push(start[1]!);
    else if (line.trim() === "" || (items.length > 0 && /^\s/.test(line))) {
      // Dòng thụt vào là phần tiếp của câu trên; bỏ phần thụt để markdown không hiểu thành khối code.
      if (items.length > 0) items[items.length - 1] += `\n${line.replace(/^ {1,4}/, "")}`;
    } else break;
  }
  return { items: items.map((item) => item.trim()), end: at };
}

/**
 * Tách phần "Thử nhanh" để người học tự trả lời từng câu. Thiếu đáp án cho câu nào
 * thì giữ nguyên bài giảng, không hiện câu hỏi mà không có gì để đối chiếu.
 */
export function splitCheck(markdown: string): { lecture: string; questions: CheckQuestion[] } {
  const whole = { lecture: markdown, questions: [] };
  const lines = linesOutsideCode(markdown);
  const heading = lines.findIndex(({ line, isCode }) => !isCode && CHECK_HEADING.test(line));
  if (heading === -1) return whole;
  const asked = readNumbered(lines, heading + 1);
  if (!ANSWERS.test(lines[asked.end]?.line.trim() ?? "")) return whole;
  const answered = readNumbered(lines, asked.end + 1);
  if (asked.items.length === 0 || asked.items.length !== answered.items.length) return whole;
  return {
    lecture: [...lines.slice(0, heading), ...lines.slice(answered.end)].map(({ line }) => line).join("\n").trim(),
    questions: asked.items.map((question, index) => ({ question, answer: answered.items[index]! })),
  };
}
