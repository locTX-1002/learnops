import { splitGoal } from "@/features/items/lesson-guide";
import { plainText } from "./search-text";

export type FlashcardKind = "vocab" | "check" | "checkpoint" | "summary";

export interface FlashcardVoice {
  text: string;
  lang: "zh-CN" | "ja-JP" | "en-US";
}

/** Chữ Hán đứng một mình không cho biết là tiếng Trung hay Kanji tiếng Nhật, nên phải lấy theo khóa. */
type HanVoiceLang = "zh-CN" | "ja-JP";

export interface WeekFlashcard {
  id: string;
  itemId: string;
  itemTitle: string;
  kind: FlashcardKind;
  front: string;
  back: string;
  hint?: string;
  /** Short answer text used by the typing active-recall mode. */
  typedAnswer: string;
  /** Optional SpeechSynthesis target when real CJK or English vocab is detected. */
  voice: FlashcardVoice | null;
  /** Use exact character comparison (no diacritic folding) for CJK answers. */
  exactMatch: boolean;
}

export interface FlashcardLessonInput {
  id: string;
  title: string;
  descriptionMd: string | null;
}

export interface TypedAnswerResult {
  match: "exact" | "near" | "miss";
  expected: string;
}

export const MAX_TABLE_CARDS_PER_LESSON = 5;
export const MAX_CHECK_CARDS_PER_LESSON = 3;
export const MAX_DECK_CARDS = 28;

const KANA_RE = /[\u3040-\u30ff]/;
const CJK_RE = /[\u3040-\u30ff\u4e00-\u9fff]/;
const LATIN_RE = /\p{Script=Latin}/u;
/** Đoạn chữ Trung hoặc Nhật liền nhau, kể cả dấu câu nằm giữa. */
const CJK_RUN_RE = /[\u3040-\u30ff\u4e00-\u9fff](?:[\s\u3000-\u30ff\u4e00-\u9fff！，：；？]*[\u3001-\u30ff\u4e00-\u9fff！？])?/g;
const VIETNAMESE_RE = /[ăâđêôơưàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i;
const CODE_LIKE_RE = /[{};=><`$\\]|\b(?:SELECT|FROM|WHERE|docker|dotnet|kubectl|git|curl)\b/i;

const CHECK_HEADINGS = new Set(["# Thử nhanh", "# Quick check"]);
const ANSWER_HEADERS = new Set(["**Đáp án:**", "**Answers:**"]);
const TRAILING_MARKERS = ["**Video:**", "**Đọc thêm:**", "**Read more:**", "## "];
const NUMBERED_RE = /^([1-9]\d*)\.\s+(.*)$/;
const SEPARATOR_ROW_RE = /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/;
const HEADING_RE = /^#{1,6}\s+/;

const FRONT_HEADER_HINTS = [
  "chu han",
  "hanzi",
  "ky tu",
  "characters",
  "thanh ngu",
  "idiom",
  "expression",
  "cum tu / thanh ngu",
  "mau cau n1",
  "n1 pattern",
  "mau cau",
  "mau",
  "pattern",
  "tro tu",
  "particle",
  "cap hay nham",
  "confusable pair",
  "tu vung",
  "word",
  "term",
  "thuat ngu",
  "ky hieu",
  "mark",
  "hu tu",
  "marker",
  "dang cau",
  "form",
  "thi",
  "tense",
];

const BACK_HEADER_HINTS = [
  "nghia bong",
  "figurative meaning",
  "nghia thuc",
  "real-world meaning",
  "nghia cot loi",
  "core meaning",
  "nghia",
  "meaning",
  "y nghia",
  "core job",
  "vai tro",
  "dich chuan",
  "translation",
  "cach doc",
  "reading",
  "quy tac gon",
  "quick rule",
  "ket luan",
  "takeaway",
  "cum tu hay dung",
  "high-utility phrases",
  "cum tu tu nhien",
  "natural phrases",
  "mau cau chuyen nghiep",
  "reliable phrase",
  "natural frame",
  "mau cau tu nhien",
  "core nuance",
  "sac thai cot loi",
  "plain equivalent",
  "nghia tuong duong",
  "meo tranh nham",
  "watch out for",
  "meo phan biet nhanh",
  "quick distinction cue",
];

const HINT_HEADER_HINTS = [
  "pinyin",
  "phien am",
  "vi du cau hoan chinh",
  "vi du thuc te",
  "real example",
  "vi du",
  "example",
  "tu mau",
  "real word",
  "hinh dang cao do",
  "pitch contour",
  "hoan canh dung",
  "when to use",
  "ngu canh nen dung",
  "typical context",
  "best setting",
  "muc dich",
  "goal",
];

const ENGLISH_PHRASE_HEADERS = new Set([
  "cum tu hay dung",
  "high-utility phrases",
  "cum tu tu nhien",
  "natural phrases",
  "mau cau chuyen nghiep",
  "reliable phrase",
  "natural frame",
  "mau cau tu nhien",
  "expression",
  "cum tu / thanh ngu",
  "affirmative",
  "khang dinh",
  "polite phrasing",
  "cau lich su nen dung",
  "present deduction",
  "suy doan hien tai",
]);

export function containsCjk(text: string): boolean {
  return CJK_RE.test(text);
}

export function cleanMarkdownInline(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\([^)\s]+\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/(?<![\p{L}\p{N}])_([^_]+)_(?![\p{L}\p{N}])/gu, "$1")
    .replace(/[*`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeText(markdown: string): string {
  return markdown.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function openingFenceLength(line: string): number {
  const trimmed = line.trimStart();
  let count = 0;
  while (count < trimmed.length && trimmed[count] === "`") count += 1;
  return count >= 3 ? count : 0;
}

function isClosingFence(line: string, length: number): boolean {
  const trimmed = line.trim();
  if (trimmed.length < length) return false;
  for (let i = 0; i < trimmed.length; i += 1) {
    if (trimmed[i] !== "`") return false;
  }
  return true;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim();
  const inner = trimmed.replace(/^\|/, "").replace(/\|$/, "");
  return inner.split("|").map((cell) => cleanMarkdownInline(cell));
}

function scoreHeader(header: string, hints: readonly string[]): number {
  const norm = plainText(header);
  if (!norm) return -1;
  const idx = hints.findIndex((hint) => norm === hint || norm.includes(hint));
  return idx === -1 ? -1 : hints.length - idx;
}

function cleanSpeechSegment(raw: string): string {
  const cleaned = cleanMarkdownInline(raw)
    .replace(/\([^)]*\)/g, " ")
    .replace(/（[^）]*）/g, " ")
    .replace(/[…]+/g, "")
    .replace(/\.{3,}/g, "")
    .split(/\s*\/\s*/)[0]!
    .replace(/^\s*[*·]+\s*|\s*[*·]+\s*$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned;
}

/** Câu hỏi lẫn tiếng Việt hoặc tiếng Anh: chỉ lấy đoạn chữ Trung/Nhật dài nhất để đọc. */
function cjkSpeechText(text: string): string {
  if (!LATIN_RE.test(text)) return cleanSpeechSegment(text);
  const runs = cleanMarkdownInline(text).replace(/\([^)]*\)|（[^）]*）/g, " ").match(CJK_RUN_RE) ?? [];
  return runs.reduce((best, run) => (run.length > best.length ? run : best), "");
}

/**
 * Detect SpeechSynthesis voice only from trustworthy signals:
 * Kana -> ja-JP, Han -> the course language, or explicit English phrase table columns -> en-US.
 */
export function detectCardVoice(
  text: string,
  allowEnglish = false,
  hanLang: HanVoiceLang = "zh-CN",
): FlashcardVoice | null {
  if (containsCjk(text)) {
    const spoken = cjkSpeechText(text);
    if (!containsCjk(spoken) || spoken.length > 90) return null;
    return { text: spoken, lang: KANA_RE.test(spoken) ? "ja-JP" : hanLang };
  }
  const candidate = cleanSpeechSegment(text);
  if (!candidate || candidate.length > 90) return null;
  if (
    allowEnglish &&
    /[A-Za-z]{2,}/.test(candidate) &&
    !VIETNAMESE_RE.test(candidate) &&
    !CODE_LIKE_RE.test(candidate)
  ) {
    return { text: candidate, lang: "en-US" };
  }
  return null;
}

function extractTypedAnswer(back: string): string {
  const firstLine = back.split(/\n+/)[0]?.trim() ?? back.trim();
  return firstLine.replace(/\s+/g, " ").trim();
}

function hasEnglishHeader(header: string): boolean {
  return ENGLISH_PHRASE_HEADERS.has(plainText(header));
}

function pickTableColumns(headers: readonly string[]): {
  frontIndex: number;
  backIndex: number;
  hintIndex: number;
} {
  if (headers.length < 2) return { frontIndex: 0, backIndex: 0, hintIndex: -1 };
  if (headers.length === 2) {
    return { frontIndex: 0, backIndex: 1, hintIndex: -1 };
  }

  let bestFront = -1;
  let bestFrontScore = 0;
  headers.forEach((header, idx) => {
    const score = scoreHeader(header, FRONT_HEADER_HINTS);
    if (score > bestFrontScore) {
      bestFrontScore = score;
      bestFront = idx;
    }
  });
  if (bestFront === -1) bestFront = 0;

  let bestBack = -1;
  let bestBackScore = 0;
  headers.forEach((header, idx) => {
    if (idx === bestFront) return;
    const score = scoreHeader(header, BACK_HEADER_HINTS);
    if (score > bestBackScore) {
      bestBackScore = score;
      bestBack = idx;
    }
  });
  if (bestBack === -1) bestBack = bestFront === headers.length - 1 ? 0 : headers.length - 1;

  let bestHint = -1;
  let bestHintScore = 0;
  headers.forEach((header, idx) => {
    if (idx === bestFront || idx === bestBack) return;
    const score = scoreHeader(header, HINT_HEADER_HINTS);
    if (score > bestHintScore) {
      bestHintScore = score;
      bestHint = idx;
    }
  });
  if (bestHint === -1) {
    bestHint = headers.findIndex((_, idx) => idx !== bestFront && idx !== bestBack);
  }

  return { frontIndex: bestFront, backIndex: bestBack, hintIndex: bestHint };
}

export function extractTableCards(
  itemId: string,
  itemTitle: string,
  markdown: string,
  maxCards = MAX_TABLE_CARDS_PER_LESSON,
  hanLang: HanVoiceLang = "zh-CN",
): WeekFlashcard[] {
  const lines = normalizeText(markdown).split("\n");
  const cards: WeekFlashcard[] = [];
  let fenceLen = 0;

  for (let i = 0; i < lines.length && cards.length < maxCards; i += 1) {
    const line = lines[i]!;
    if (fenceLen > 0) {
      if (isClosingFence(line, fenceLen)) fenceLen = 0;
      continue;
    }
    const opened = openingFenceLength(line);
    if (opened > 0) {
      fenceLen = opened;
      continue;
    }

    const next = lines[i + 1];
    if (!next || !line.includes("|") || !SEPARATOR_ROW_RE.test(next.trim())) continue;

    const headers = splitTableRow(line);
    if (headers.length < 2) continue;

    const { frontIndex, backIndex, hintIndex } = pickTableColumns(headers);
    const frontHeader = headers[frontIndex] ?? "";
    const backHeader = headers[backIndex] ?? "";
    const frontAllowEn = hasEnglishHeader(frontHeader);
    const backAllowEn = hasEnglishHeader(backHeader);

    let rowIdx = i + 2;
    while (rowIdx < lines.length && cards.length < maxCards) {
      const rowLine = lines[rowIdx]!.trim();
      if (!rowLine || !rowLine.includes("|")) break;
      const cells = splitTableRow(rowLine);
      const front = cells[frontIndex]?.trim() ?? "";
      const back = cells[backIndex]?.trim() ?? "";
      const hint = hintIndex >= 0 ? cells[hintIndex]?.trim() ?? "" : "";
      if (front && back && front !== back) {
        const typedAnswer = extractTypedAnswer(back);
        const voice =
          detectCardVoice(front, frontAllowEn, hanLang) ??
          detectCardVoice(back, backAllowEn, hanLang) ??
          null;
        cards.push({
          id: `${itemId}:tbl:${i}:${rowIdx}`,
          itemId,
          itemTitle,
          kind: "vocab",
          front,
          back,
          ...(hint && hint !== front && hint !== back ? { hint } : {}),
          typedAnswer,
          voice,
          exactMatch: containsCjk(typedAnswer),
        });
      }
      rowIdx += 1;
    }
    i = rowIdx - 1;
  }

  return cards;
}

export function extractQuickCheckCards(
  itemId: string,
  itemTitle: string,
  markdown: string,
  maxCards = MAX_CHECK_CARDS_PER_LESSON,
  hanLang: HanVoiceLang = "zh-CN",
): WeekFlashcard[] {
  const lines = normalizeText(markdown).split("\n");
  let fenceLen = 0;
  let sectionStart = -1;
  let sectionEnd = lines.length;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    if (fenceLen > 0) {
      if (isClosingFence(line, fenceLen)) fenceLen = 0;
      continue;
    }
    const opened = openingFenceLength(line);
    if (opened > 0) {
      fenceLen = opened;
      continue;
    }
    const trimmed = line.trim();
    if (sectionStart < 0) {
      if (CHECK_HEADINGS.has(trimmed)) sectionStart = i + 1;
    } else if (line.trimStart().startsWith("# ")) {
      sectionEnd = i;
      break;
    }
  }
  if (sectionStart < 0) return [];

  let answersIndex = -1;
  fenceLen = 0;
  for (let i = sectionStart; i < sectionEnd; i += 1) {
    const line = lines[i]!;
    if (fenceLen > 0) {
      if (isClosingFence(line, fenceLen)) fenceLen = 0;
      continue;
    }
    const opened = openingFenceLength(line);
    if (opened > 0) {
      fenceLen = opened;
      continue;
    }
    if (ANSWER_HEADERS.has(line.trim())) {
      answersIndex = i;
      break;
    }
  }
  if (answersIndex < 0) return [];

  const questions: { key: string; text: string }[] = [];
  const seenKeys = new Set<string>();
  let currentKey: string | null = null;
  let buffer: string[] = [];
  fenceLen = 0;
  const flushQ = () => {
    if (currentKey && !seenKeys.has(currentKey)) {
      seenKeys.add(currentKey);
      questions.push({ key: currentKey, text: cleanMarkdownInline(buffer.join(" ")) });
    }
    currentKey = null;
    buffer = [];
  };
  for (let i = sectionStart; i < answersIndex; i += 1) {
    const line = lines[i]!;
    if (fenceLen > 0) {
      if (currentKey) buffer.push(line);
      if (isClosingFence(line, fenceLen)) fenceLen = 0;
      continue;
    }
    const match = NUMBERED_RE.exec(line);
    if (match) {
      flushQ();
      currentKey = match[1]!;
      buffer.push(match[2]!);
      continue;
    }
    const opened = openingFenceLength(line);
    if (opened > 0) fenceLen = opened;
    if (currentKey) buffer.push(line);
  }
  flushQ();

  const answers = new Map<string, string>();
  let afterBlank = false;
  fenceLen = 0;
  currentKey = null;
  buffer = [];
  const flushA = () => {
    if (currentKey && !answers.has(currentKey)) {
      answers.set(currentKey, cleanMarkdownInline(buffer.join(" ")));
    }
    currentKey = null;
    buffer = [];
    afterBlank = false;
  };
  for (let i = answersIndex + 1; i < sectionEnd; i += 1) {
    const line = lines[i]!;
    if (fenceLen > 0) {
      if (currentKey) buffer.push(line);
      if (isClosingFence(line, fenceLen)) fenceLen = 0;
      continue;
    }
    if (!line.trim()) {
      if (currentKey) afterBlank = true;
      continue;
    }
    const match = NUMBERED_RE.exec(line);
    if (match) {
      flushA();
      currentKey = match[1]!;
      buffer.push(match[2]!);
      continue;
    }
    if (!currentKey) continue;
    const opened = openingFenceLength(line);
    if (afterBlank) {
      if (line.startsWith(" ") || line.startsWith("\t") || opened > 0) {
        afterBlank = false;
        buffer.push(line);
        if (opened > 0) fenceLen = opened;
        continue;
      }
      break;
    }
    if (TRAILING_MARKERS.some((marker) => line.trimStart().startsWith(marker))) break;
    buffer.push(line);
    if (opened > 0) fenceLen = opened;
  }
  flushA();

  const cards: WeekFlashcard[] = [];
  for (const q of questions) {
    if (cards.length >= maxCards) break;
    const ans = answers.get(q.key);
    if (!q.text || !ans) continue;
    const typedAnswer = extractTypedAnswer(ans);
    cards.push({
      id: `${itemId}:chk:${q.key}`,
      itemId,
      itemTitle,
      kind: "check",
      front: q.text,
      back: ans,
      typedAnswer,
      voice: containsCjk(q.text) ? detectCardVoice(q.text, false, hanLang) : containsCjk(ans) ? detectCardVoice(ans, false, hanLang) : null,
      exactMatch: containsCjk(typedAnswer),
    });
  }
  return cards;
}

function firstSummaryParagraph(markdown: string): string {
  const paragraphs = normalizeText(markdown).split(/\n{2,}/);
  for (const raw of paragraphs) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (HEADING_RE.test(trimmed)) continue;
    if (trimmed.startsWith("```") || trimmed.startsWith("|")) continue;
    if (trimmed.startsWith("**Video:**") || trimmed.startsWith("**Đọc thêm:**") || trimmed.startsWith("**Read more:**")) {
      continue;
    }
    const cleaned = cleanMarkdownInline(trimmed.replace(/^\s*[-*+]\s+/gm, ""));
    if (cleaned.length >= 12) {
      return cleaned.length > 260 ? `${cleaned.slice(0, 257).trimEnd()}...` : cleaned;
    }
  }
  return "";
}

export function extractFallbackCard(
  itemId: string,
  itemTitle: string,
  markdown: string | null,
  hanLang: HanVoiceLang = "zh-CN",
): WeekFlashcard | null {
  if (!markdown || !markdown.trim()) return null;
  const { goal, before } = splitGoal(normalizeText(markdown));
  if (goal.trim()) {
    const cleanedGoal = cleanMarkdownInline(goal);
    return {
      id: `${itemId}:goal`,
      itemId,
      itemTitle,
      kind: "checkpoint",
      front: itemTitle,
      back: cleanedGoal,
      typedAnswer: extractTypedAnswer(cleanedGoal),
      voice: containsCjk(itemTitle) ? detectCardVoice(itemTitle, false, hanLang) : null,
      exactMatch: containsCjk(cleanedGoal),
    };
  }
  const summary = firstSummaryParagraph(before || markdown);
  if (!summary) return null;
  return {
    id: `${itemId}:sum`,
    itemId,
    itemTitle,
    kind: "summary",
    front: itemTitle,
    back: summary,
    typedAnswer: extractTypedAnswer(summary),
    voice: containsCjk(itemTitle) ? detectCardVoice(itemTitle, false, hanLang) : null,
    exactMatch: containsCjk(summary),
  };
}

export function extractWeekFlashcards(
  lessons: readonly FlashcardLessonInput[],
  maxDeckCards = MAX_DECK_CARDS,
): WeekFlashcard[] {
  const seen = new Set<string>();
  const deck: WeekFlashcard[] = [];
  // Tuần nào của khóa tiếng Nhật cũng có kana, còn khóa tiếng Trung thì không.
  const hanLang = lessons.some((lesson) => KANA_RE.test(lesson.descriptionMd ?? "")) ? "ja-JP" : "zh-CN";

  for (const lesson of lessons) {
    if (deck.length >= maxDeckCards) break;
    const title = lesson.title.trim();
    const md = lesson.descriptionMd;
    if (!title || !md || !md.trim()) continue;

    const tableCards = extractTableCards(lesson.id, title, md, MAX_TABLE_CARDS_PER_LESSON, hanLang);
    const checkCards = extractQuickCheckCards(lesson.id, title, md, MAX_CHECK_CARDS_PER_LESSON, hanLang);
    const candidates =
      tableCards.length > 0 || checkCards.length > 0
        ? [...tableCards, ...checkCards]
        : [extractFallbackCard(lesson.id, title, md, hanLang)].filter((card): card is WeekFlashcard => card !== null);

    for (const card of candidates) {
      if (deck.length >= maxDeckCards) break;
      const dedupeKey = `${plainText(card.front)}::${plainText(card.back)}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      deck.push(card);
    }
  }

  return deck;
}

function stripTrailingPunctuation(text: string): string {
  return text.replace(/[.,!?;:。！？；：、]+$/gu, "").trim();
}

function stripOuterParens(text: string): string {
  return text.replace(/\s*[（(][^）)]*[）)]\s*/g, " ").replace(/\s+/g, " ").trim();
}

export function checkTypedAnswer(input: string, card: Pick<WeekFlashcard, "typedAnswer" | "exactMatch">): TypedAnswerResult {
  const expected = card.typedAnswer.trim();
  const rawInput = input.trim();
  if (!rawInput || !expected) {
    return { match: "miss", expected };
  }

  const expectsCjk = card.exactMatch || containsCjk(expected);
  if (expectsCjk) {
    const cleanIn = stripTrailingPunctuation(rawInput.replace(/\s+/g, ""));
    const cleanExp = stripTrailingPunctuation(expected.replace(/\s+/g, ""));
    const coreExp = stripTrailingPunctuation(stripOuterParens(expected).replace(/\s+/g, ""));
    if (cleanIn === cleanExp) return { match: "exact", expected };
    if (coreExp && cleanIn === coreExp) return { match: "exact", expected };
    return { match: "miss", expected };
  }

  const lowerIn = stripTrailingPunctuation(rawInput.replace(/\s+/g, " ").toLowerCase());
  const lowerExp = stripTrailingPunctuation(expected.replace(/\s+/g, " ").toLowerCase());
  if (lowerIn === lowerExp) return { match: "exact", expected };

  const foldedIn = plainText(lowerIn);
  const foldedExp = plainText(lowerExp);
  if (foldedIn && foldedIn === foldedExp) return { match: "near", expected };

  const coreExp = stripTrailingPunctuation(stripOuterParens(lowerExp));
  if (coreExp && coreExp !== lowerExp) {
    if (lowerIn === coreExp) return { match: "exact", expected };
    if (foldedIn && foldedIn === plainText(coreExp)) return { match: "near", expected };
  }

  return { match: "miss", expected };
}
