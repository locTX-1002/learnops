// Pure parser extracting interactive vocabulary rows, CJK/Kana characters, and Quick Check quiz items
// from lesson Markdown so every lesson becomes an interactive study workspace with zero hardcoded duplicates.

export type LessonDomain = "chinese" | "japanese" | "english" | "it";

export interface VocabRow {
  term: string;
  reading: string;
  meaning: string;
  lang: "zh-CN" | "ja-JP" | "en-US" | null;
  cjkChars: string[];
  speakText: string;
}

export interface QuickCheckItem {
  number: number;
  question: string;
  answer: string;
}

const HANZI_RE = /[\u4e00-\u9fff]/g;
const KANA_RE = /[\u3040-\u30ff]/g;
const PINYIN_TONE_RE = /[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i;
// Diacritics unique to Pinyin (macron, caron, umlaut+tone) - none exist in Vietnamese, avoiding false positives on Vietnamese prose.
const PINYIN_EXCLUSIVE_RE = /[āǎēěīǐōǒūǔǖǘǚǜ]/i;
const IPA_RE = /\/[^/\s]*[ˈˌːɪʊəæɒɔɑʌɜθðʃʒŋɾɲʔ][^/\s]*\//;
const HEADER_SKIP_RE = /^(?:nhóm|ký hiệu|group|symbol|cột|column|tình huống|scenario|lệnh|command|tham số|parameter|loại|type|bước|step|mức|level|cách|method|ví dụ|example|chữ|từ|word|char|chữ hán|kana|kanji|pinyin|romaji|nghĩa|meaning|english|việt|phát âm|pronunciation|mẹo|tip)$/i;

/** Strips basic Markdown emphasis/backticks/links to get crisp display/TTS text. */
export function stripMdInline(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => stripMdInline(cell));
}

function isSeparatorRow(line: string): boolean {
  const cells = splitTableRow(line);
  return cells.length >= 2 && cells.every((c) => /^:?-{2,}:?$/.test(c.replace(/\s+/g, "")));
}

function uniqueChars(text: string, regex: RegExp): string[] {
  const seen = new Set<string>();
  const matches = text.match(regex) ?? [];
  for (const ch of matches) seen.add(ch);
  return [...seen];
}

/** Extracts single Chinese characters from bold/backtick/plain mentions in prose (e.g., "一, 丨, 丿, ㇏, 丶, 亅" or "去, 书, 七, 西"). */
export function extractLessonChars(markdown: string, domain: LessonDomain): string[] {
  if (domain === "chinese") return uniqueChars(markdown, HANZI_RE).slice(0, 16);
  if (domain === "japanese") {
    const kana = uniqueChars(markdown, KANA_RE);
    const kanji = uniqueChars(markdown, HANZI_RE);
    return [...kana, ...kanji].slice(0, 16);
  }
  return [];
}

/** Detects whether a lesson is Chinese, Japanese, English, or IT engineering. */
export function detectLessonDomain(title: string, markdown: string): LessonDomain {
  const titleLower = title.toLowerCase();
  const strippedMd = markdown.replace(/https?:\/\/\S+/g, " ");
  const combined = `${title}\n${strippedMd}`;
  const lower = combined.toLowerCase();
  const kanaCount = (combined.match(KANA_RE) ?? []).length;
  const hanziCount = (combined.match(HANZI_RE) ?? []).length;
  const hasPinyin =
    PINYIN_EXCLUSIVE_RE.test(combined) ||
    /\bpinyin\b|\bhsk\b|thanh mẫu|vận mẫu|thanh điệu|biến điệu|tiếng trung|chữ hán/i.test(lower);
  if (kanaCount >= 3 || /\bhiragana\b|\bkatakana\b|\bkana\b|\bkanji\b|\bjlpt\b|\bromaji\b/i.test(lower)) {
    return "japanese";
  }
  if (hanziCount >= 2 || hasPinyin) return "chinese";
  if (
    IPA_RE.test(combined) ||
    /\b(?:cambridge|oxford|british council|bbc learning|englishclub|elllo|cefr|a1|a2|b1|b2|c1|c2|present simple|past simple|first conditional|second conditional|third conditional|idiom|phrasal verb|collocation|shadowing|academic word list|plain english|minimal pair|linked speech|word stress|pronunciation|phonemic|tone and register)\b|câu điều kiện|mẫu câu giao tiếp|phiên âm|cặp âm|nghe chép chính tả|nối âm|trọng âm từ/i.test(lower) ||
    /\benglish\b|tiếng anh|phát âm|từ vựng|ngữ pháp|giao tiếp|nghe hiểu|luyện nói/i.test(titleLower)
  ) {
    return "english";
  }
  return "it";
}

/** Extracts interactive vocabulary/sound rows from Markdown tables inside a lesson. */
export function parseVocabTables(markdown: string, domain: LessonDomain): VocabRow[] {
  if (domain === "it") return [];
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  const rows: VocabRow[] = [];

  for (let i = 0; i < lines.length - 1; i++) {
    const headerLine = lines[i]!;
    const sepLine = lines[i + 1]!;
    if (!headerLine.includes("|") || !isSeparatorRow(sepLine)) continue;

    const headers = splitTableRow(headerLine);
    const hasPronunciationCol = headers.some((h) => /pinyin|romaji|ipa|phiên âm|phát âm|đọc|reading|kana|ký hiệu|chữ|từ|word|âm/i.test(h));
    if (!hasPronunciationCol && domain === "english") continue;

    let j = i + 2;
    while (j < lines.length && lines[j]!.includes("|") && lines[j]!.trim() !== "") {
      const cells = splitTableRow(lines[j]!);
      j += 1;
      if (cells.length < 2) continue;

      const term = cells[0] ?? "";
      const reading = cells.length >= 3 ? (cells[1] ?? "") : "";
      const meaning = cells.length >= 3 ? (cells[2] ?? "") : (cells[1] ?? "");
      if (!term || HEADER_SKIP_RE.test(term)) continue;

      const joined = `${term} ${reading} ${meaning}`;
      const hasKana = KANA_RE.test(joined);
      KANA_RE.lastIndex = 0;
      const hasHanzi = HANZI_RE.test(joined);
      HANZI_RE.lastIndex = 0;
      const hasPinyin = PINYIN_TONE_RE.test(joined);

      // Skip abstract sound-group reference rows that have no concrete word/character/symbol unless they hold pinyin/kana/hanzi.
      if (domain === "chinese" && !hasHanzi && !hasPinyin && term.split(" ").length > 3) continue;
      if (domain === "japanese" && !hasKana && !hasHanzi) continue;

      const lang: VocabRow["lang"] =
        domain === "japanese" && (hasKana || hasHanzi)
          ? "ja-JP"
          : domain === "chinese" && (hasHanzi || hasPinyin)
            ? "zh-CN"
            : domain === "english"
              ? "en-US"
              : null;
      if (!lang) continue;

      const cjkChars =
        lang === "ja-JP"
          ? [...uniqueChars(term, KANA_RE), ...uniqueChars(term, HANZI_RE)].slice(0, 6)
          : lang === "zh-CN"
            ? uniqueChars(term, HANZI_RE).slice(0, 6)
            : [];

      const speakText =
        lang === "zh-CN"
          ? (uniqueChars(term, HANZI_RE).length > 0 ? term.replace(/[^\u4e00-\u9fff]/g, "") : reading.split(/[,\s/]+/)[0] || term)
          : lang === "ja-JP"
            ? term
            : term;

      // Avoid duplicate terms
      if (rows.some((r) => r.term === term && r.reading === reading)) continue;
      rows.push({ term, reading, meaning, lang, cjkChars, speakText });
    }
    i = j - 1;
  }

  return rows.slice(0, 24);
}

function parseNumberedItems(block: string): Map<number, string> {
  const result = new Map<number, string>();
  const lines = block.replaceAll("\r\n", "\n").split("\n");
  let currentNum = 0;
  let buffer: string[] = [];

  const flush = () => {
    if (currentNum > 0 && buffer.length > 0) {
      result.set(currentNum, stripMdInline(buffer.join(" ")));
    }
  };

  for (const line of lines) {
    const m = /^\s*(\d+)\.\s+(.*)$/.exec(line);
    if (m) {
      flush();
      currentNum = Number(m[1]);
      buffer = [m[2] ?? ""];
    } else if (currentNum > 0 && line.trim() !== "") {
      buffer.push(line.trim());
    }
  }
  flush();
  return result;
}

/** Extracts numbered questions + answers from `# Thử nhanh` / `# Quick check` blocks. */
export function parseQuickCheck(markdown: string): QuickCheckItem[] {
  const normalized = markdown.replaceAll("\r\n", "\n");
  const checkMatch = /(?:^|\n)#{1,3}[ \t]+(?:Thử nhanh|Quick check)[^\n]*\n([\s\S]*)$/i.exec(normalized);
  if (!checkMatch) return [];

  const section = checkMatch[1] ?? "";
  const ansSplit = section.split(/\n+\*\*(?:Đáp án|Answers):\*\*[ \t]*\n+/i);
  const qMap = parseNumberedItems(ansSplit[0] ?? "");
  const aMap = parseNumberedItems(ansSplit[1] ?? "");
  if (qMap.size === 0) return [];

  return [...qMap.entries()].map(([number, question]) => ({
    number,
    question,
    answer: aMap.get(number) ?? "",
  }));
}
