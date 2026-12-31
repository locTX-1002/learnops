/** Từ hoặc câu mẫu lấy từ chính bài giảng, để phần luyện dùng đúng nội dung vừa đọc. */
export interface LessonPhrase {
  text: string;
  /** Pinyin hoặc romaji. Trống khi bài không ghi cách đọc. */
  reading: string;
  meaning: string;
  lang: "zh-CN" | "ja-JP" | "en-US";
}

/** Ít câu hơn thì chưa đủ để gọi là bài học ngoại ngữ. */
const MIN_PHRASES = 2;
const MAX_PHRASES = 12;

const KANA = /[\u3040-\u309f\u30a1-\u30fa]/;
const HAN = /[\u4e00-\u9fff]/;
/** Chỉ gồm chữ Trung, chữ Nhật, dấu câu, số và khoảng trắng. Có chữ Latin là công thức hoặc lời giải thích. */
const CJK_TEXT = "[\\d\\s\\u2026\\u3000-\\u30ff\\u4e00-\\u9fff\\uff01-\\uff5e]+";
const PINYIN = /^[a-zāáǎàēéěèīíǐìōóǒòūúǔùüǖǘǚǜ'’\s.,!?…-]+$/i;
const ROMAJI = /^[a-zāīūēō'\s-]+$/i;

/** "- **câu** (*cách đọc*) — nghĩa", có thể mở đầu bằng tên vai "A:", hoặc "- **câu (cách đọc):** nghĩa". */
const CJK_ITEM = new RegExp(`^(?:[A-Z]: )?(${CJK_TEXT}?)(?: \\(([^()]+)\\))?(?: —|:) (.+)$`);
const CJK_CELL = new RegExp(`^(${CJK_TEXT}?) ?\\(([^()]+)\\)(?: — .+)?$`);
/** Câu tiếng Anh in đậm, viết hoa đầu câu và có dấu kết câu. Tên khái niệm trong bài IT không có dấu kết câu. */
const ENGLISH_ITEM = /^[-*] +\*\*([A-Z][A-Za-z0-9 ,.;:'’!?%-]+[.!?])\*\* — (.+)$/;

const READING_HEADER = /^(?:pinyin|romaji|cách đọc|reading)$/i;
const MEANING_HEADER = /nghĩa|meaning|outcome/i;

const plain = (markdown: string) => markdown.replace(/[*`]/g, "").replace(/\s+/g, " ").trim();
/** Bỏ dấu ba chấm ở đầu và cuối, vì đó là chỗ người học tự điền. */
const trimBlank = (text: string) => text.replace(/^[\s…]+|[\s…]+$/g, "");

/** Các dòng nằm ngoài khối code. */
export function linesOutsideCode(markdown: string): { line: string; isCode: boolean }[] {
  let fence = "";
  return markdown
    .replaceAll("\r\n", "\n")
    .split("\n")
    .map((line) => {
      const mark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
      if (!fence && mark) {
        fence = mark;
        return { line, isCode: true };
      }
      if (fence && mark?.startsWith(fence)) {
        fence = "";
        return { line, isCode: true };
      }
      return { line, isCode: fence !== "" };
    });
}

function phrase(text: string, reading: string, meaning: string): LessonPhrase | null {
  const clean = trimBlank(text);
  const cleanReading = trimBlank(reading);
  if (!KANA.test(clean) && !HAN.test(clean)) return null;
  const lang = KANA.test(clean) ? "ja-JP" : "zh-CN";
  const isReading = (lang === "ja-JP" ? ROMAJI : PINYIN).test(cleanReading);
  return { text: clean, reading: isReading ? cleanReading : "", meaning, lang };
}

function fromList(line: string): LessonPhrase | null {
  const english = ENGLISH_ITEM.exec(line);
  // "p.m." cũng kết thúc bằng dấu chấm, nên đòi ít nhất ba từ để chắc là một câu.
  if (english && english[1]!.split(" ").length >= 3) {
    return { text: english[1]!, reading: "", meaning: plain(english[2]!), lang: "en-US" };
  }
  if (!/^[-*] /.test(line)) return null;
  const item = CJK_ITEM.exec(plain(line.slice(2)));
  return item && phrase(item[1]!, item[2] ?? "", item[3]!);
}

function fromTable(header: string[], rows: string[][]): LessonPhrase[] {
  const readingAt = header.findIndex((name) => READING_HEADER.test(name));
  const meaningAt = (after: number) => {
    const right = header.findIndex((name, index) => index > after && MEANING_HEADER.test(name));
    return right === -1 ? header.findIndex((name) => MEANING_HEADER.test(name)) : right;
  };
  return rows.flatMap((cells) => {
    if (readingAt > 0) {
      const text = cells[readingAt - 1] ?? "";
      const reading = cells[readingAt] ?? "";
      // Một ô ghi nhiều chữ thì tách ra, miễn là số cách đọc khớp số chữ.
      const readings = reading.split(/\s*[/·]\s*/);
      const texts = text.split(/\s*\/\s*/).length === readings.length ? text.split(/\s*\/\s*/) : text.split(" ");
      if (texts.length !== readings.length || /[\da-z]/i.test(text)) return [];
      return texts.map((part, index) => phrase(part, readings[index]!, cells[meaningAt(readingAt)] ?? ""));
    }
    return cells.map((cell, index) => {
      const found = CJK_CELL.exec(cell);
      const made = found && phrase(found[1]!, found[2]!, cells[meaningAt(index)] ?? "");
      return made?.reading ? made : null;
    });
  }).filter((found) => found !== null);
}

/**
 * Lấy từ và câu mẫu trong danh sách ví dụ và bảng của bài giảng.
 * Bài không phải ngoại ngữ thì trả danh sách rỗng, nên cũng là cách nhận ra bài nào có phần luyện.
 */
export function lessonPhrases(markdown: string): LessonPhrase[] {
  const lines = linesOutsideCode(markdown).map(({ line, isCode }) => (isCode ? "" : line));
  const cellsOf = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map(plain);
  const found: LessonPhrase[] = [];
  for (let at = 0; at < lines.length; at++) {
    if (lines[at]!.includes("|") && /^\|?[\s:|-]*--[\s:|-]*$/.test(lines[at + 1] ?? "")) {
      const end = lines.findIndex((line, index) => index > at + 1 && !line.includes("|"));
      const rows = lines.slice(at + 2, end === -1 ? undefined : end);
      found.push(...fromTable(cellsOf(lines[at]!), rows.map(cellsOf)));
      at += rows.length + 1;
      continue;
    }
    const item = fromList(lines[at]!);
    if (item) found.push(item);
  }
  // Tiếng Nhật có Kanji đứng một mình, nên cả bài theo một ngôn ngữ.
  const lang = found.some((item) => item.lang === "ja-JP") ? "ja-JP" : found.some((item) => item.lang === "zh-CN") ? "zh-CN" : "en-US";
  const unique = new Map(
    found
      .filter((item) => (item.lang === "en-US") === (lang === "en-US"))
      .map((item) => [item.text, { ...item, lang }] as const),
  );
  return unique.size < MIN_PHRASES ? [] : [...unique.values()].slice(0, MAX_PHRASES);
}

/** Chữ Hán và kana trong câu, mỗi chữ một lần, để tập viết. */
export const writableChars = (text: string) => [...new Set([...text].filter((char) => KANA.test(char) || HAN.test(char)))];
