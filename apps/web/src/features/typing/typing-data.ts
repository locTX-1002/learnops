// Pure data & engines for LearnOps Multi-Language Typing Suite (/practice/typing).
// Zero React dependencies, zero network/IME requirements.

export type TypingMode = "pinyin" | "kana" | "dictation";
export type KanaScript = "hiragana" | "katakana";
export type DictationAccent = "en-US" | "en-GB";

export interface LocalizedText {
  vi: string;
  en: string;
}

/* -------------------------------------------------------------------------- */
/*  Tab 1: Pinyin Rail Typer (中文)                                           */
/* -------------------------------------------------------------------------- */

export interface PinyinDrill {
  id: string;
  hanzi: string;
  pinyinMarked: string;
  pinyinNumbered: string;
  pinyinPlain: string;
  meaning: LocalizedText;
  distractors: readonly [string, string, string];
}

export const PINYIN_DRILLS: readonly PinyinDrill[] = [
  { id: "nihao", hanzi: "你好", pinyinMarked: "nǐ hǎo", pinyinNumbered: "ni3 hao3", pinyinPlain: "ni hao", meaning: { vi: "Xin chào", en: "Hello" }, distractors: ["您好", "好吗", "你们"] },
  { id: "xiexie", hanzi: "谢谢", pinyinMarked: "xiè xie", pinyinNumbered: "xie4 xie5", pinyinPlain: "xie xie", meaning: { vi: "Cảm ơn", en: "Thank you" }, distractors: ["对不起", "休息", "写字"] },
  { id: "zaijian", hanzi: "再见", pinyinMarked: "zài jiàn", pinyinNumbered: "zai4 jian4", pinyinPlain: "zai jian", meaning: { vi: "Tạm biệt", en: "Goodbye" }, distractors: ["现在", "看见", "在家"] },
  { id: "xuexi", hanzi: "学习", pinyinMarked: "xué xí", pinyinNumbered: "xue2 xi2", pinyinPlain: "xue xi", meaning: { vi: "Học tập", en: "To study" }, distractors: ["学校", "学生", "练习"] },
  { id: "gongzuo", hanzi: "工作", pinyinMarked: "gōng zuò", pinyinNumbered: "gong1 zuo4", pinyinPlain: "gong zuo", meaning: { vi: "Công việc / làm việc", en: "Work / job" }, distractors: ["工人", "公司", "作业"] },
  { id: "heshui", hanzi: "喝水", pinyinMarked: "hē shuǐ", pinyinNumbered: "he1 shui3", pinyinPlain: "he shui", meaning: { vi: "Uống nước", en: "Drink water" }, distractors: ["喝茶", "水果", "冷水"] },
  { id: "zhongguo", hanzi: "中国", pinyinMarked: "zhōng guó", pinyinNumbered: "zhong1 guo2", pinyinPlain: "zhong guo", meaning: { vi: "Trung Quốc", en: "China" }, distractors: ["中文", "中午", "国家"] },
  { id: "laoshi", hanzi: "老师", pinyinMarked: "lǎo shī", pinyinNumbered: "lao3 shi1", pinyinPlain: "lao shi", meaning: { vi: "Giáo viên", en: "Teacher" }, distractors: ["老板", "律师", "学生"] },
  { id: "pengyou", hanzi: "朋友", pinyinMarked: "péng you", pinyinNumbered: "peng2 you5", pinyinPlain: "peng you", meaning: { vi: "Bạn bè", en: "Friend" }, distractors: ["同事", "同学", "客人"] },
  { id: "shijian", hanzi: "时间", pinyinMarked: "shí jiān", pinyinNumbered: "shi2 jian1", pinyinPlain: "shi jian", meaning: { vi: "Thời gian", en: "Time" }, distractors: ["房间", "今天", "分钟"] },
  { id: "jintian", hanzi: "今天", pinyinMarked: "jīn tiān", pinyinNumbered: "jin1 tian1", pinyinPlain: "jin tian", meaning: { vi: "Hôm nay", en: "Today" }, distractors: ["明天", "昨天", "今年"] },
  { id: "mingtian", hanzi: "明天", pinyinMarked: "míng tiān", pinyinNumbered: "ming2 tian1", pinyinPlain: "ming tian", meaning: { vi: "Ngày mai", en: "Tomorrow" }, distractors: ["今天", "明年", "天气"] },
  { id: "meiguanxi", hanzi: "没关系", pinyinMarked: "méi guān xi", pinyinNumbered: "mei2 guan1 xi5", pinyinPlain: "mei guan xi", meaning: { vi: "Không sao đâu", en: "It does not matter" }, distractors: ["不客气", "没有", "关系"] },
  { id: "bukeqi", hanzi: "不客气", pinyinMarked: "bù kè qi", pinyinNumbered: "bu4 ke4 qi5", pinyinPlain: "bu ke qi", meaning: { vi: "Không có gì (đừng khách sáo)", en: "You are welcome" }, distractors: ["没关系", "请进", "客气"] },
  { id: "duoshaoqian", hanzi: "多少钱", pinyinMarked: "duō shao qián", pinyinNumbered: "duo1 shao5 qian2", pinyinPlain: "duo shao qian", meaning: { vi: "Bao nhiêu tiền?", en: "How much money?" }, distractors: ["多少", "便宜", "人民币"] },
  { id: "huochezhan", hanzi: "火车站", pinyinMarked: "huǒ chē zhàn", pinyinNumbered: "huo3 che1 zhan4", pinyinPlain: "huo che zhan", meaning: { vi: "Ga tàu hỏa", en: "Train station" }, distractors: ["地铁站", "飞机场", "出租车"] },
];

const TONE_MARKS: Record<string, readonly [string, string, string, string, string]> = {
  a: ["ā", "á", "ǎ", "à", "a"],
  e: ["ē", "é", "ě", "è", "e"],
  i: ["ī", "í", "ǐ", "ì", "i"],
  o: ["ō", "ó", "ǒ", "ò", "o"],
  u: ["ū", "ú", "ǔ", "ù", "u"],
  ü: ["ǖ", "ǘ", "ǚ", "ǜ", "ü"],
  A: ["Ā", "Á", "Ǎ", "À", "A"],
  E: ["Ē", "É", "Ě", "È", "E"],
  I: ["Ī", "Í", "Ǐ", "Ì", "I"],
  O: ["Ō", "Ó", "Ǒ", "Ò", "O"],
  U: ["Ū", "Ú", "Ǔ", "Ù", "U"],
  Ü: ["Ǖ", "Ǘ", "Ǚ", "Ǜ", "Ü"],
};

/** Converts a single numbered pinyin syllable (e.g. "ni3", "lv3", "lu:3", "ma5") to tone-marked form. */
export function convertPinyinSyllable(raw: string): string {
  const normalized = raw.replace(/u:/gi, (m) => (m[0] === "U" ? "Ü" : "ü")).replace(/v/g, "ü").replace(/V/g, "Ü");
  const match = normalized.match(/^([a-zA-ZüÜ]+)([1-5])$/);
  if (!match) return normalized;

  const base = match[1]!;
  const toneIndex = Number(match[2]) - 1;
  if (toneIndex === 4) return base; // Neutral tone 5 drops the digit.

  const lower = base.toLowerCase();
  let targetPos = -1;
  if (lower.includes("a")) targetPos = lower.indexOf("a");
  else if (lower.includes("e")) targetPos = lower.indexOf("e");
  else if (lower.includes("ou")) targetPos = lower.indexOf("o");
  else {
    for (let i = lower.length - 1; i >= 0; i--) {
      if ("aeiouü".includes(lower[i]!)) {
        targetPos = i;
        break;
      }
    }
  }
  if (targetPos < 0) return base;
  const ch = base[targetPos]!;
  const marked = TONE_MARKS[ch]?.[toneIndex] ?? ch;
  return base.slice(0, targetPos) + marked + base.slice(targetPos + 1);
}

/** Converts a full numbered pinyin string (e.g. "ni3 hao3" -> "nǐ hǎo"). */
export function convertPinyinNumbers(input: string): string {
  return input.replace(/[a-zA-ZüÜ]+:?[1-5]/g, (token) => convertPinyinSyllable(token));
}

function normalizePinyinCompare(raw: string): string {
  return raw.toLowerCase().replace(/u:/g, "ü").replace(/v/g, "ü").replace(/\s+/g, "").trim();
}

export function stripToneMarks(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u0304\u030c]/g, "")
    .normalize("NFC")
    .replace(/v/gi, "ü")
    .replace(/u:/gi, "ü")
    .replace(/[1-5]/g, "")
    .replace(/\s+/g, "")
    .toLowerCase()
    .trim();
}

/** Returns true when user input matches the drill's tone-marked, numbered, or plain pinyin. */
export function matchesPinyinInput(input: string, drill: PinyinDrill): boolean {
  const clean = input.trim();
  if (!clean) return false;
  const converted = normalizePinyinCompare(convertPinyinNumbers(clean));
  const targetMarked = normalizePinyinCompare(drill.pinyinMarked);
  if (converted === targetMarked) return true;
  return stripToneMarks(clean) === stripToneMarks(drill.pinyinPlain);
}

/** Checks exact tone accuracy when learner enters tone digits or diacritics. */
export function hasExactPinyinTones(input: string, drill: PinyinDrill): boolean {
  const converted = normalizePinyinCompare(convertPinyinNumbers(input));
  return converted === normalizePinyinCompare(drill.pinyinMarked);
}

/** Bỏ dấu câu, khoảng trắng và chữ hoa, giữ nguyên dấu thanh. */
const pinyinLetters = (raw: string) => normalizePinyinCompare(raw.normalize("NFC")).replace(/[^\p{L}]/gu, "");

/** Chấm pinyin gõ cho cả câu: đúng chữ mà sai hoặc thiếu thanh thì báo riêng, không coi là đúng. */
export function gradePinyin(input: string, reading: string): "right" | "tone" | "wrong" {
  const typed = pinyinLetters(convertPinyinNumbers(input));
  const expected = pinyinLetters(reading);
  if (typed === expected) return "right";
  return typed !== "" && stripToneMarks(typed) === stripToneMarks(expected) ? "tone" : "wrong";
}

/** Deterministic 4-candidate array containing the target Hanzi plus 3 distractors. */
export function buildPinyinCandidates(drill: PinyinDrill, seedIndex: number): string[] {
  const pool = [drill.hanzi, ...drill.distractors];
  const shift = ((seedIndex * 3) + 1) % pool.length;
  return pool.map((_, i) => pool[(i + shift) % pool.length]!);
}

/* -------------------------------------------------------------------------- */
/*  Tab 2: Kana Typing Express (日本語)                                        */
/* -------------------------------------------------------------------------- */

export interface KanaDrill {
  id: string;
  kana: string;
  script: KanaScript;
  romajiHint: string;
  meaning: LocalizedText;
  focusTag: LocalizedText;
}

export const KANA_DRILLS: readonly KanaDrill[] = [
  { id: "kitte", kana: "きって", script: "hiragana", romajiHint: "kitte", meaning: { vi: "Tem thư", en: "Postage stamp" }, focusTag: { vi: "Âm ngắt っ", en: "Gemination っ" } },
  { id: "gakkou", kana: "がっこう", script: "hiragana", romajiHint: "gakkou", meaning: { vi: "Trường học", en: "School" }, focusTag: { vi: "Âm ngắt っ", en: "Gemination っ" } },
  { id: "zasshi", kana: "ざっし", script: "hiragana", romajiHint: "zasshi", meaning: { vi: "Tạp chí", en: "Magazine" }, focusTag: { vi: "Âm ngắt っ", en: "Gemination っ" } },
  { id: "kippu", kana: "きっぷ", script: "hiragana", romajiHint: "kippu", meaning: { vi: "Vé tàu", en: "Train ticket" }, focusTag: { vi: "Âm ngắt っ", en: "Gemination っ" } },
  { id: "nihon", kana: "にほん", script: "hiragana", romajiHint: "nihonn", meaning: { vi: "Nhật Bản", en: "Japan" }, focusTag: { vi: "Âm mũi ん", en: "Moraic ん" } },
  { id: "shinkansen", kana: "しんかんせん", script: "hiragana", romajiHint: "shinkansenn", meaning: { vi: "Tàu cao tốc Shinkansen", en: "Bullet train" }, focusTag: { vi: "Âm mũi ん", en: "Moraic ん" } },
  { id: "tenki", kana: "てんき", script: "hiragana", romajiHint: "tenki", meaning: { vi: "Thời tiết", en: "Weather" }, focusTag: { vi: "Âm mũi ん", en: "Moraic ん" } },
  { id: "byouin", kana: "びょういん", script: "hiragana", romajiHint: "byouinn", meaning: { vi: "Bệnh viện", en: "Hospital" }, focusTag: { vi: "Âm ghép びょ", en: "Digraph びょ" } },
  { id: "ryokou", kana: "りょこう", script: "hiragana", romajiHint: "ryokou", meaning: { vi: "Du lịch", en: "Travel" }, focusTag: { vi: "Âm ghép りょ", en: "Digraph りょ" } },
  { id: "chuugoku", kana: "ちゅうごく", script: "hiragana", romajiHint: "chuugoku", meaning: { vi: "Trung Quốc", en: "China" }, focusTag: { vi: "Âm ghép ちゅ", en: "Digraph ちゅ" } },
  { id: "shashin", kana: "しゃしん", script: "hiragana", romajiHint: "shashinn", meaning: { vi: "Bức ảnh", en: "Photograph" }, focusTag: { vi: "Âm ghép しゃ", en: "Digraph しゃ" } },
  { id: "coffee", kana: "コーヒー", script: "katakana", romajiHint: "ko-hi-", meaning: { vi: "Cà phê", en: "Coffee" }, focusTag: { vi: "Katakana ー", en: "Katakana ー" } },
  { id: "pasokon", kana: "パソコン", script: "katakana", romajiHint: "pasokonn", meaning: { vi: "Máy tính cá nhân", en: "Personal computer" }, focusTag: { vi: "Katakana", en: "Katakana" } },
  { id: "takushii", kana: "タクシー", script: "katakana", romajiHint: "takushi-", meaning: { vi: "Taxi", en: "Taxi" }, focusTag: { vi: "Katakana ー", en: "Katakana ー" } },
  { id: "resutoran", kana: "レストラン", script: "katakana", romajiHint: "resutorann", meaning: { vi: "Nhà hàng", en: "Restaurant" }, focusTag: { vi: "Katakana", en: "Katakana" } },
  { id: "suteeshon", kana: "ステーション", script: "katakana", romajiHint: "sute-shonn", meaning: { vi: "Nhà ga", en: "Station" }, focusTag: { vi: "Katakana ー", en: "Katakana ー" } },
];

const ROMAJI_TABLE: Record<string, string> = {
  // 3-char digraphs & palatalized syllables
  kya: "きゃ", kyu: "きゅ", kyo: "きょ",
  gya: "ぎゃ", gyu: "ぎゅ", gyo: "ぎょ",
  sha: "しゃ", shu: "しゅ", sho: "しょ", she: "しぇ",
  sya: "しゃ", syu: "しゅ", syo: "しょ",
  cha: "ちゃ", chu: "ちゅ", cho: "ちょ", che: "ちぇ",
  tya: "ちゃ", tyu: "ちゅ", tyo: "ちょ",
  nya: "にゃ", nyu: "にゅ", nyo: "にょ",
  hya: "ひゃ", hyu: "ひゅ", hyo: "ひょ",
  bya: "びゃ", byu: "びゅ", byo: "びょ",
  pya: "ぴゃ", pyu: "ぴゅ", pyo: "ぴょ",
  mya: "みゃ", myu: "みゅ", myo: "みょ",
  rya: "りゃ", ryu: "りゅ", ryo: "りょ",
  jya: "じゃ", jyu: "じゅ", jyo: "じょ",
  zya: "じゃ", zyu: "じゅ", zyo: "じょ",
  shi: "し", chi: "ち", tsu: "つ",
  // 2-char syllables
  ka: "か", ki: "き", ku: "く", ke: "け", ko: "こ",
  ga: "が", gi: "ぎ", gu: "ぐ", ge: "げ", go: "ご",
  sa: "さ", si: "し", su: "す", se: "せ", so: "そ",
  za: "ざ", zi: "じ", zu: "ず", ze: "ぜ", zo: "ぞ",
  ja: "じゃ", ji: "じ", ju: "じゅ", je: "じぇ", jo: "じょ",
  ta: "た", ti: "ち", tu: "つ", te: "て", to: "と",
  da: "だ", di: "ぢ", du: "づ", de: "で", do: "ど",
  na: "な", ni: "に", nu: "ぬ", ne: "ね", no: "の",
  ha: "は", hi: "ひ", hu: "ふ", he: "へ", ho: "ほ",
  fu: "ふ", fa: "ふぁ", fi: "ふぃ", fe: "ふぇ", fo: "ふぉ",
  ba: "ば", bi: "び", bu: "ぶ", be: "べ", bo: "ぼ",
  pa: "ぱ", pi: "ぴ", pu: "ぷ", pe: "ぺ", po: "ぽ",
  ma: "ま", mi: "み", mu: "む", me: "め", mo: "も",
  ya: "や", yu: "ゆ", yo: "よ",
  ra: "ら", ri: "り", ru: "る", re: "れ", ro: "ろ",
  wa: "わ", wo: "を",
  // 1-char vowels & long vowel bar
  a: "あ", i: "い", u: "う", e: "え", o: "お",
  "-": "ー",
};

function hiraToKata(str: string): string {
  let out = "";
  for (const ch of str) {
    const code = ch.charCodeAt(0);
    if (code >= 0x3041 && code <= 0x3096) out += String.fromCharCode(code + 0x60);
    else out += ch;
  }
  return out;
}

/** Converts live Romaji input to Hiragana or Katakana (handles っ gemination, ん, and Katakana ー). */
export function romajiToKana(input: string, script: KanaScript): string {
  const s = input.toLowerCase();
  let out = "";
  let i = 0;

  while (i < s.length) {
    const ch = s[i]!;
    const next = s[i + 1] ?? "";

    // Explicit moraic n: "nn" or "n'"
    if (ch === "n" && (next === "n" || next === "'")) {
      out += "ん";
      i += 2;
      continue;
    }

    // Double consonant gemination (except n and vowels).
    if (
      next === ch &&
      /[bcdfghjklmpqrstvwxyz]/.test(ch) &&
      ch !== "n"
    ) {
      out += "っ";
      i += 1;
      continue;
    }

    // 3-char, 2-char, then 1-char match.
    const tri = s.slice(i, i + 3);
    if (tri.length === 3 && ROMAJI_TABLE[tri]) {
      out += ROMAJI_TABLE[tri]!;
      i += 3;
      continue;
    }

    const bi = s.slice(i, i + 2);
    if (bi.length === 2 && ROMAJI_TABLE[bi]) {
      out += ROMAJI_TABLE[bi]!;
      i += 2;
      continue;
    }

    // Single "n" followed by a non-vowel, non-y consonant becomes ん.
    if (ch === "n" && next && !/[aeiouy']/.test(next)) {
      out += "ん";
      i += 1;
      continue;
    }

    if (ROMAJI_TABLE[ch]) {
      out += ROMAJI_TABLE[ch]!;
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }

  return script === "katakana" ? hiraToKata(out) : out;
}

const KANA_ONLY = /^[\u3040-\u309f\u30a1-\u30fc\d]+$/;
const kanaLetters = (raw: string) => hiraToKata(raw.replace(/[\s、。！？!?,.]/g, ""));

/** Có Kanji thì không gõ được chỉ bằng romaji. */
export const isTypeableKana = (text: string) => KANA_ONLY.test(kanaLetters(text));

/** Romaji gõ vào có ra đúng chữ kana của câu không, bất kể Hiragana hay Katakana. */
export function matchesKana(input: string, text: string): boolean {
  // Âm n cuối câu thường được gõ một lần thay vì hai.
  return kanaLetters(romajiToKana(input.trim().replace(/([aiueo])n$/i, "$1nn"), "katakana")) === kanaLetters(text);
}

/* -------------------------------------------------------------------------- */
/*  Tab 3: English Dictation & Diff                                           */
/* -------------------------------------------------------------------------- */

export interface DictationDrill {
  id: string;
  sentence: string;
  focusEndings: readonly string[];
  translation: LocalizedText;
  tip: LocalizedText;
}

export const DICTATION_DRILLS: readonly DictationDrill[] = [
  { id: "tickets-checked", sentence: "She checked both tickets before the train arrived.", focusEndings: ["checked", "tickets", "arrived"], translation: { vi: "Cô ấy đã kiểm tra cả hai vé trước khi tàu tới.", en: "Pay attention to past -ed and plural -s endings." }, tip: { vi: "Chú ý đuôi /t/ ở checked, /s/ ở tickets và /d/ ở arrived.", en: "Listen for /t/ in checked, /s/ in tickets, and /d/ in arrived." } },
  { id: "morning-coffee", sentence: "He orders coffee and walks to the station every morning.", focusEndings: ["orders", "walks"], translation: { vi: "Anh ấy gọi cà phê và đi bộ tới ga mỗi sáng.", en: "Notice third-person singular -s endings." }, tip: { vi: "Đừng nuốt đuôi -s của orders và walks.", en: "Keep the -s endings on orders and walks." } },
  { id: "saved-notes", sentence: "I saved my notes and reviewed three flashcards yesterday.", focusEndings: ["saved", "notes", "reviewed", "flashcards"], translation: { vi: "Tôi đã lưu ghi chú và ôn ba thẻ ghi nhớ hôm qua.", en: "Watch every -ed and plural -s ending." }, tip: { vi: "Bốn từ khóa mang đuôi -ed hoặc -s nối âm rất nhẹ.", en: "Four content words carry soft -ed or -s endings." } },
  { id: "platform-changed", sentence: "The announcer explained that platform five changed twice.", focusEndings: ["explained", "changed"], translation: { vi: "Phát thanh viên giải thích rằng sân ga số 5 đã đổi hai lần.", en: "Listen closely to past-tense clusters." }, tip: { vi: "Giữ âm /d/ cuối ở explained và changed.", en: "Keep the final /d/ sound in explained and changed." } },
  { id: "tests-passed", sentence: "All integration tests passed after we fixed the query.", focusEndings: ["tests", "passed", "fixed"], translation: { vi: "Mọi bài kiểm thử tích hợp đều đạt sau khi chúng tôi sửa truy vấn.", en: "Engineering dictation with -sts and -ed clusters." }, tip: { vi: "Cụm phụ âm tests, passed, fixed rất hay bị bỏ đuôi.", en: "Consonant clusters in tests, passed, and fixed drop easily." } },
  { id: "updates-shipped", sentence: "Our team shipped two small updates before lunch.", focusEndings: ["shipped", "updates"], translation: { vi: "Nhóm chúng tôi đã phát hành hai bản cập nhật nhỏ trước bữa trưa.", en: "Clear -ed and plural -s endings." }, tip: { vi: "Nghe âm bật /t/ ở shipped và /s/ ở updates.", en: "Catch the /t/ stop in shipped and /s/ in updates." } },
  { id: "bags-packed", sentence: "They packed their bags and waited by the gate.", focusEndings: ["packed", "bags", "waited"], translation: { vi: "Họ đã xếp túi và chờ ngay cạnh cửa ra tàu.", en: "Contrast /t/, /z/, and /ɪd/ endings." }, tip: { vi: "Chú ý ba cách đọc đuôi: packed /t/, bags /z/, waited /ɪd/.", en: "Notice /t/ in packed, /z/ in bags, and /ɪd/ in waited." } },
  { id: "builds-faster", sentence: "Caching dependencies makes our Docker builds much faster.", focusEndings: ["dependencies", "makes", "builds"], translation: { vi: "Lưu cache thư viện giúp bản build Docker nhanh hơn nhiều.", en: "Plural and third-person -s endings in DevOps talk." }, tip: { vi: "Giữ rõ -s ở dependencies, makes và builds.", en: "Hold onto -s on dependencies, makes, and builds." } },
  { id: "questions-asked", sentence: "She answered every question and asked for honest feedback.", focusEndings: ["answered", "asked"], translation: { vi: "Cô ấy trả lời mọi câu hỏi và đề nghị góp ý thẳng thắn.", en: "Track both regular past-tense verbs." }, tip: { vi: "Chú ý answered kết thúc bằng /d/, asked kết thúc bằng /t/.", en: "answered ends in /d/, while asked ends in /t/." } },
  { id: "schedules-open", sentence: "The station opens early and closes after midnight.", focusEndings: ["opens", "closes"], translation: { vi: "Nhà ga mở cửa sớm và đóng sau nửa đêm.", en: "Listen for /z/ vs /ɪz/ verb endings." }, tip: { vi: "closes có thêm một âm tiết /ɪz/ ở cuối.", en: "closes adds an extra /ɪz/ syllable." } },
  { id: "windows-glowed", sentence: "Warm lights glowed inside the carriages as dawn broke.", focusEndings: ["lights", "glowed", "carriages"], translation: { vi: "Ánh đèn ấm tỏa sáng trong các toa tàu khi bình minh ló rạng.", en: "Narrative sentence with -s and -ed cues." }, tip: { vi: "Nghe kỹ carriages (/ɪz/) và glowed (/d/).", en: "Catch carriages (/ɪz/) and glowed (/d/)." } },
  { id: "progress-tracked", sentence: "He practiced daily and tracked every lesson in his roadmap.", focusEndings: ["practiced", "tracked"], translation: { vi: "Anh ấy luyện tập hằng ngày và theo dõi mọi bài học trong lộ trình.", en: "Notice the double /t/ past endings." }, tip: { vi: "Cả practiced và tracked đều kết thúc bằng âm /t/.", en: "Both practiced and tracked end with a crisp /t/." } },
];

export type DiffStatus = "correct" | "typo" | "missing" | "extra";

export interface DiffToken {
  expected?: string;
  actual?: string;
  status: DiffStatus;
  droppedEnding: "-ed" | "-s" | null;
}

export interface DictationDiffResult {
  tokens: DiffToken[];
  accuracyPercent: number;
  droppedEndings: string[];
  isExact: boolean;
}

function tokenizeWords(raw: string): string[] {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + cost);
    }
  }
  return dp[m]![n]!;
}

function detectDroppedEnding(expected: string, actual: string): "-ed" | "-s" | null {
  if (expected.length > 3 && actual.length >= 2) {
    if ((expected.endsWith("ed") && expected.slice(0, -2) === actual) || (expected.endsWith("d") && expected.slice(0, -1) === actual)) {
      return "-ed";
    }
    if ((expected.endsWith("es") && expected.slice(0, -2) === actual) || (expected.endsWith("s") && expected.slice(0, -1) === actual)) {
      return "-s";
    }
  }
  return null;
}

/** Word-level edit-distance alignment with explicit -ed / -s dropped-ending diagnostics. */
export function diffDictationWords(expectedSentence: string, actualInput: string): DictationDiffResult {
  const exp = tokenizeWords(expectedSentence);
  const act = tokenizeWords(actualInput);
  const m = exp.length;
  const n = act.length;

  const dp = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i]![0] = i;
  for (let j = 0; j <= n; j++) dp[0]![j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const subCost = exp[i - 1] === act[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + subCost);
    }
  }

  const tokens: DiffToken[] = [];
  const droppedEndings: string[] = [];
  let i = m;
  let j = n;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && exp[i - 1] === act[j - 1]) {
      tokens.push({ expected: exp[i - 1], actual: act[j - 1], status: "correct", droppedEnding: null });
      i--;
      j--;
    } else if (i > 0 && j > 0 && dp[i]![j] === dp[i - 1]![j - 1]! + 1) {
      const e = exp[i - 1]!;
      const a = act[j - 1]!;
      const dropped = detectDroppedEnding(e, a);
      if (dropped) droppedEndings.push(`${e} (${dropped})`);
      const closeEnough = dropped !== null || levenshtein(e, a) <= Math.max(2, Math.floor(e.length / 3));
      tokens.push({ expected: e, actual: a, status: closeEnough ? "typo" : "missing", droppedEnding: dropped });
      i--;
      j--;
    } else if (i > 0 && dp[i]![j] === dp[i - 1]![j]! + 1) {
      tokens.push({ expected: exp[i - 1], status: "missing", droppedEnding: null });
      i--;
    } else {
      tokens.push({ actual: act[j - 1], status: "extra", droppedEnding: null });
      j--;
    }
  }

  tokens.reverse();
  droppedEndings.reverse();
  const correctCount = tokens.filter((t) => t.status === "correct").length;
  const accuracyPercent = m === 0 ? 100 : Math.round((correctCount / m) * 100);
  const isExact = tokens.every((t) => t.status === "correct") && m === n;
  return { tokens, accuracyPercent, droppedEndings, isExact };
}
