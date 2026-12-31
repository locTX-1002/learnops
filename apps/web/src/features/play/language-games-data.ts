import { toneLevel, type Tone } from "./tones";
import type { PlayResult } from "./tones";

export const MINIMAL_PAIRS_PLAY_KEY = "minimal-pairs" as const;
export const KANA_MATCH_PLAY_KEY = "kana-match" as const;
export const TONE_SANDHI_PLAY_KEY = "tone-sandhi" as const;

export type EnglishAccent = "en-US" | "en-GB";
export type PairSide = "a" | "b";
export type MandarinTone = 1 | 2 | 3 | 4 | 5;
export type TonePair = readonly [MandarinTone, MandarinTone];

export interface MinimalPairWord {
  word: string;
  ipaUs: string;
  ipaGb: string;
  meaningVi: string;
  meaningEn: string;
  mouthTipVi: string;
  mouthTipEn: string;
}

export interface MinimalPairItem {
  key: string;
  contrastLabel: string;
  a: MinimalPairWord;
  b: MinimalPairWord;
  defaultTarget: PairSide;
}

export interface KanaOption {
  kana: string;
  romaji: string;
  speechText: string;
  anchorWord: string;
  anchorVi: string;
  anchorEn: string;
  strokeTipVi: string;
  strokeTipEn: string;
}

export interface KanaMatchItem {
  key: string;
  scriptLabelVi: string;
  scriptLabelEn: string;
  contrastLabel: string;
  a: KanaOption;
  b: KanaOption;
  defaultTarget: PairSide;
}

export interface ToneSandhiItem {
  key: string;
  hanzi: string;
  originalPinyin: string;
  spokenPinyin: string;
  originalTones: TonePair;
  spokenTones: TonePair;
  ruleCode: string;
  ruleLabelVi: string;
  ruleLabelEn: string;
  meaningVi: string;
  meaningEn: string;
  explanationVi: string;
  explanationEn: string;
  choices: readonly TonePair[];
}

export interface ComboState {
  current: number;
  best: number;
}

export const MINIMAL_PAIRS_ITEMS: readonly MinimalPairItem[] = [
  {
    key: "ship-sheep",
    contrastLabel: "/ɪ/ vs /iː/",
    a: {
      word: "ship",
      ipaUs: "/ʃɪp/",
      ipaGb: "/ʃɪp/",
      meaningVi: "con tàu",
      meaningEn: "vessel",
      mouthTipVi: "Nguyên âm ngắn, môi thả lỏng và kết thúc nhanh.",
      mouthTipEn: "Short lax vowel, lips relaxed, quick release.",
    },
    b: {
      word: "sheep",
      ipaUs: "/ʃiːp/",
      ipaGb: "/ʃiːp/",
      meaningVi: "con cừu",
      meaningEn: "wool animal",
      mouthTipVi: "Kéo dài hơi, khóe miệng căng nhẹ sang hai bên.",
      mouthTipEn: "Long tense vowel, corners of the mouth slightly spread.",
    },
    defaultTarget: "b",
  },
  {
    key: "live-leave",
    contrastLabel: "/ɪ/ vs /iː/",
    a: {
      word: "live",
      ipaUs: "/lɪv/",
      ipaGb: "/lɪv/",
      meaningVi: "sống",
      meaningEn: "reside",
      mouthTipVi: "Âm /ɪ/ ngắn, bật nhẹ xuống âm /v/.",
      mouthTipEn: "Short /ɪ/ dropping cleanly into voiced /v/.",
    },
    b: {
      word: "leave",
      ipaUs: "/liːv/",
      ipaGb: "/liːv/",
      meaningVi: "rời đi",
      meaningEn: "depart",
      mouthTipVi: "Âm /iː/ kéo dài gấp rưỡi trước khi rung môi /v/.",
      mouthTipEn: "Hold /iː/ noticeably longer before the voiced /v/.",
    },
    defaultTarget: "a",
  },
  {
    key: "bat-bet",
    contrastLabel: "/æ/ vs /e/",
    a: {
      word: "bat",
      ipaUs: "/bæt/",
      ipaGb: "/bæt/",
      meaningVi: "con dơi / gậy đánh bóng",
      meaningEn: "flying mammal / stick",
      mouthTipVi: "Hạ cằm sâu và mở rộng miệng sang ngang.",
      mouthTipEn: "Drop the jaw lower and spread the mouth wider.",
    },
    b: {
      word: "bet",
      ipaUs: "/bɛt/",
      ipaGb: "/bet/",
      meaningVi: "đặt cược",
      meaningEn: "wager",
      mouthTipVi: "Miệng mở vừa phải, lưỡi đặt cao hơn một chút.",
      mouthTipEn: "Medium jaw opening with the tongue slightly higher.",
    },
    defaultTarget: "a",
  },
  {
    key: "light-right",
    contrastLabel: "/l/ vs /r/",
    a: {
      word: "light",
      ipaUs: "/laɪt/",
      ipaGb: "/laɪt/",
      meaningVi: "ánh sáng / nhẹ",
      meaningEn: "brightness / not heavy",
      mouthTipVi: "Đầu lưỡi chạm rõ chân răng cửa trên.",
      mouthTipEn: "Press the tongue tip firmly against the upper ridge.",
    },
    b: {
      word: "right",
      ipaUs: "/raɪt/",
      ipaGb: "/raɪt/",
      meaningVi: "bên phải / đúng",
      meaningEn: "direction / correct",
      mouthTipVi: "Cuộn lưỡi lơ lửng không chạm nóc họng, hơi chu môi.",
      mouthTipEn: "Float or curl the tongue back without touching the roof.",
    },
    defaultTarget: "b",
  },
  {
    key: "think-sink",
    contrastLabel: "/θ/ vs /s/",
    a: {
      word: "think",
      ipaUs: "/θɪŋk/",
      ipaGb: "/θɪŋk/",
      meaningVi: "suy nghĩ",
      meaningEn: "consider",
      mouthTipVi: "Đặt nhẹ đầu lưỡi giữa hai hàm răng rồi thổi hơi mềm.",
      mouthTipEn: "Place the tongue tip lightly between teeth and blow softly.",
    },
    b: {
      word: "sink",
      ipaUs: "/sɪŋk/",
      ipaGb: "/sɪŋk/",
      meaningVi: "chìm / bồn rửa",
      meaningEn: "go under / basin",
      mouthTipVi: "Giữ lưỡi sau răng, tiếng xì sắc và mảnh hơn.",
      mouthTipEn: "Keep the tongue behind teeth for a sharper hiss.",
    },
    defaultTarget: "a",
  },
  {
    key: "full-fool",
    contrastLabel: "/ʊ/ vs /uː/",
    a: {
      word: "full",
      ipaUs: "/fʊl/",
      ipaGb: "/fʊl/",
      meaningVi: "đầy / no",
      meaningEn: "filled up",
      mouthTipVi: "Nguyên âm ngắn, môi hơi mở tự nhiên.",
      mouthTipEn: "Short relaxed vowel with loosely rounded lips.",
    },
    b: {
      word: "fool",
      ipaUs: "/fuːl/",
      ipaGb: "/fuːl/",
      meaningVi: "người ngốc",
      meaningEn: "silly person",
      mouthTipVi: "Chu môi tròn hơn và ngân dài âm /uː/.",
      mouthTipEn: "Round the lips tighter and sustain /uː/ longer.",
    },
    defaultTarget: "b",
  },
];

export const KANA_MATCH_ITEMS: readonly KanaMatchItem[] = [
  {
    key: "shi-tsu",
    scriptLabelVi: "Katakana dễ nhầm",
    scriptLabelEn: "Look-alike Katakana",
    contrastLabel: "シ vs ツ",
    a: {
      kana: "シ",
      romaji: "shi",
      speechText: "し",
      anchorWord: "シャツ (shatsu)",
      anchorVi: "áo sơ mi",
      anchorEn: "shirt",
      strokeTipVi: "Hai nét chấm nằm ngang, nét dài hất từ dưới lên phải như mặt cười nghiêng.",
      strokeTipEn: "Two horizontal ticks stacked vertically; long stroke sweeps upward from bottom-left.",
    },
    b: {
      kana: "ツ",
      romaji: "tsu",
      speechText: "つ",
      anchorWord: "ツアー (tsuaa)",
      anchorVi: "chuyến tham quan",
      anchorEn: "tour",
      strokeTipVi: "Hai nét chấm đứng song song, nét dài quét từ trên xuống trái.",
      strokeTipEn: "Two upright ticks side by side; long stroke sweeps downward from top-right.",
    },
    defaultTarget: "a",
  },
  {
    key: "so-n",
    scriptLabelVi: "Katakana dễ nhầm",
    scriptLabelEn: "Look-alike Katakana",
    contrastLabel: "ソ vs ン",
    a: {
      kana: "ソ",
      romaji: "so",
      speechText: "そ",
      anchorWord: "ソファ (sofa)",
      anchorVi: "ghế sofa",
      anchorEn: "sofa",
      strokeTipVi: "Nét chấm đứng dốc, nét dài kéo từ trên xuống giống ツ.",
      strokeTipEn: "Steep vertical tick; long stroke pulls downward like tsu.",
    },
    b: {
      kana: "ン",
      romaji: "n",
      speechText: "ん",
      anchorWord: "パン (pan)",
      anchorVi: "bánh mì",
      anchorEn: "bread",
      strokeTipVi: "Nét chấm nằm ngang, nét dài hất từ dưới lên phải giống シ.",
      strokeTipEn: "Flat horizontal tick; long stroke flicks upward like shi.",
    },
    defaultTarget: "b",
  },
  {
    key: "nu-me",
    scriptLabelVi: "Hiragana dễ nhầm",
    scriptLabelEn: "Look-alike Hiragana",
    contrastLabel: "ぬ vs め",
    a: {
      kana: "ぬ",
      romaji: "nu",
      speechText: "ぬ",
      anchorWord: "いぬ (inu)",
      anchorVi: "con chó",
      anchorEn: "dog",
      strokeTipVi: "Có thêm vòng thắt nhỏ ở đuôi (như chiếc đũa cuộn mì).",
      strokeTipEn: "Ends with a small curly loop at the bottom-right tail.",
    },
    b: {
      kana: "め",
      romaji: "me",
      speechText: "め",
      anchorWord: "あめ (ame)",
      anchorVi: "cơn mưa",
      anchorEn: "rain",
      strokeTipVi: "Đuôi vuốt mở ra tự nhiên, không có vòng thắt.",
      strokeTipEn: "Open smooth tail with no extra loop at the end.",
    },
    defaultTarget: "a",
  },
  {
    key: "ne-re",
    scriptLabelVi: "Hiragana dễ nhầm",
    scriptLabelEn: "Look-alike Hiragana",
    contrastLabel: "ね vs れ",
    a: {
      kana: "ね",
      romaji: "ne",
      speechText: "ね",
      anchorWord: "ねこ (neko)",
      anchorVi: "con mèo",
      anchorEn: "cat",
      strokeTipVi: "Cuối nét uốn vào trong tạo vòng nhỏ giống đuôi mèo cuộn.",
      strokeTipEn: "Tucks inward at the tail into a neat loop.",
    },
    b: {
      kana: "れ",
      romaji: "re",
      speechText: "れ",
      anchorWord: "れきし (rekishi)",
      anchorVi: "lịch sử",
      anchorEn: "history",
      strokeTipVi: "Cuối nét đá ngược ra ngoài, không thắt vòng.",
      strokeTipEn: "Kicks cleanly outward to the right with no loop.",
    },
    defaultTarget: "b",
  },
  {
    key: "a-o",
    scriptLabelVi: "Hiragana dễ nhầm",
    scriptLabelEn: "Look-alike Hiragana",
    contrastLabel: "あ vs お",
    a: {
      kana: "あ",
      romaji: "a",
      speechText: "あ",
      anchorWord: "あさ (asa)",
      anchorVi: "buổi sáng",
      anchorEn: "morning",
      strokeTipVi: "Nét giữa cắt dọc rồi vòng tròn không có dấu phẩy bên phải.",
      strokeTipEn: "Crosses neatly at the top and loops round without a floating dot.",
    },
    b: {
      kana: "お",
      romaji: "o",
      speechText: "お",
      anchorWord: "おちゃ (ocha)",
      anchorVi: "trà",
      anchorEn: "tea",
      strokeTipVi: "Có thêm một nét phẩy nhỏ tách rời ở góc trên bên phải.",
      strokeTipEn: "Has a distinct floating tick mark at the upper right.",
    },
    defaultTarget: "a",
  },
  {
    key: "ka-ga",
    scriptLabelVi: "Âm đục (Dakuten)",
    scriptLabelEn: "Voiced pair (Dakuten)",
    contrastLabel: "か vs が",
    a: {
      kana: "か",
      romaji: "ka",
      speechText: "か",
      anchorWord: "かばん (kaban)",
      anchorVi: "cặp sách",
      anchorEn: "bag",
      strokeTipVi: "Không có hai dấu phẩy trên đầu, bật hơi vô thanh rõ.",
      strokeTipEn: "No dakuten ticks; crisp unvoiced /k/ sound.",
    },
    b: {
      kana: "が",
      romaji: "ga",
      speechText: "が",
      anchorWord: "がくせい (gakusei)",
      anchorVi: "học sinh",
      anchorEn: "student",
      strokeTipVi: "Hai dấu dakuten (゛) biến âm /k/ thành âm hữu thanh /g/.",
      strokeTipEn: "Two dakuten ticks (゛) voice /k/ into /g/.",
    },
    defaultTarget: "b",
  },
];

export const TONE_SANDHI_ITEMS: readonly ToneSandhiItem[] = [
  {
    key: "ni-hao",
    hanzi: "你好",
    originalPinyin: "nǐ hǎo",
    spokenPinyin: "ní hǎo",
    originalTones: [3, 3],
    spokenTones: [2, 3],
    ruleCode: "3+3 -> 2+3",
    ruleLabelVi: "Hai thanh 3 liền nhau: chữ đầu lên thanh 2",
    ruleLabelEn: "Two 3rd tones in a row: first rises to 2nd",
    meaningVi: "xin chào",
    meaningEn: "hello",
    explanationVi: "Chữ 你 gốc mang thanh 3, nhưng đứng trước 好 (thanh 3) nên người bản xứ đọc thành ní hǎo (2+3).",
    explanationEn: "You read ni as 2nd tone before hao (3rd tone), producing ni2 hao3 instead of two deep dips.",
    choices: [
      [2, 3],
      [3, 3],
      [3, 2],
      [1, 3],
    ],
  },
  {
    key: "bu-dui",
    hanzi: "不对",
    originalPinyin: "bù duì",
    spokenPinyin: "bú duì",
    originalTones: [4, 4],
    spokenTones: [2, 4],
    ruleCode: "bu -> bu2",
    ruleLabelVi: "不 trước thanh 4 đổi thành thanh 2 (bú)",
    ruleLabelEn: "bu before a 4th tone rises to 2nd (bu2)",
    meaningVi: "không đúng",
    meaningEn: "incorrect",
    explanationVi: "Chữ 不 gốc mang thanh 4, gặp 对 (thanh 4) nên nâng lên thành bú duì (2+4) cho nhẹ hơi.",
    explanationEn: "Before another falling 4th tone, bu softens and rises to 2nd tone: bu2 dui4.",
    choices: [
      [4, 4],
      [2, 4],
      [4, 2],
      [1, 4],
    ],
  },
  {
    key: "yi-ge",
    hanzi: "一个",
    originalPinyin: "yī gè",
    spokenPinyin: "yí gè",
    originalTones: [1, 4],
    spokenTones: [2, 4],
    ruleCode: "yi -> yi2",
    ruleLabelVi: "一 trước thanh 4 đổi thành thanh 2 (yí)",
    ruleLabelEn: "yi before a 4th tone rises to 2nd (yi2)",
    meaningVi: "một cái",
    meaningEn: "one item",
    explanationVi: "Chữ 一 đứng trước 个 (thanh 4) phải đọc vút lên thành yí gè (2+4).",
    explanationEn: "When yi precedes a 4th-tone syllable like ge, it switches from 1st tone to rising 2nd tone.",
    choices: [
      [1, 4],
      [2, 4],
      [4, 4],
      [3, 4],
    ],
  },
  {
    key: "yi-tian",
    hanzi: "一天",
    originalPinyin: "yī tiān",
    spokenPinyin: "yì tiān",
    originalTones: [1, 1],
    spokenTones: [4, 1],
    ruleCode: "yi -> yi4",
    ruleLabelVi: "一 trước thanh 1, 2, 3 đổi thành thanh 4 (yì)",
    ruleLabelEn: "yi before tone 1, 2, or 3 falls to 4th (yi4)",
    meaningVi: "một ngày",
    meaningEn: "one day",
    explanationVi: "Vì 天 mang thanh 1 nên 一 hạ xuống thành thanh 4: yì tiān (4+1).",
    explanationEn: "Because tian is 1st tone, yi drops sharply into 4th tone: yi4 tian1.",
    choices: [
      [1, 1],
      [2, 1],
      [4, 1],
      [3, 1],
    ],
  },
  {
    key: "hen-hao",
    hanzi: "很好",
    originalPinyin: "hěn hǎo",
    spokenPinyin: "hén hǎo",
    originalTones: [3, 3],
    spokenTones: [2, 3],
    ruleCode: "3+3 -> 2+3",
    ruleLabelVi: "Hai thanh 3 liền nhau: chữ đầu lên thanh 2",
    ruleLabelEn: "Two 3rd tones in a row: first rises to 2nd",
    meaningVi: "rất tốt",
    meaningEn: "very good",
    explanationVi: "Giống 你好, chữ 很 đổi từ thanh 3 sang thanh 2 trước 好: hén hǎo (2+3).",
    explanationEn: "Just like ni hao, hen lifts from 3rd to 2nd tone before hao: hen2 hao3.",
    choices: [
      [3, 3],
      [2, 3],
      [4, 3],
      [2, 2],
    ],
  },
];

export const MINIMAL_PAIRS_KEYS = MINIMAL_PAIRS_ITEMS.map((item) => item.key);
export const KANA_MATCH_KEYS = KANA_MATCH_ITEMS.map((item) => item.key);
export const TONE_SANDHI_KEYS = TONE_SANDHI_ITEMS.map((item) => item.key);

export const sameTonePair = (left: TonePair, right: TonePair): boolean => left[0] === right[0] && left[1] === right[1];

export const formatTonePair = (pair: TonePair): string => `${pair[0]}+${pair[1]}`;

export function createMissMap(keys: readonly string[]): Record<string, number> {
  return Object.fromEntries(keys.map((key) => [key, 0]));
}

export function incrementMiss(misses: Record<string, number>, key: string): Record<string, number> {
  const current = misses[key] ?? 0;
  return { ...misses, [key]: Math.min(99, current + 1) };
}

export function toOrderedResults(keys: readonly string[], misses: Record<string, number>): PlayResult[] {
  return keys.map((key) => ({ key, misses: Math.min(99, Math.max(0, misses[key] ?? 0)) }));
}

export function updateCombo(combo: ComboState, isCorrect: boolean): ComboState {
  if (!isCorrect) return { current: 0, best: combo.best };
  const current = combo.current + 1;
  return { current, best: Math.max(combo.best, current) };
}

export function buildToneSandhiTrack(items: readonly ToneSandhiItem[] = TONE_SANDHI_ITEMS): number[] {
  const samplesPerSyllable = 16;
  const points: number[] = [];
  for (const item of items) {
    for (const tone of item.spokenTones) {
      for (let i = 0; i < samplesPerSyllable; i++) {
        const level = toneLevel(tone as Tone, i / (samplesPerSyllable - 1));
        points.push(Math.round(Math.min(100, Math.max(0, (level - 1) * 25))));
      }
    }
  }
  return points;
}

/** Tạo chuỗi tọa độ SVG polyline cho một âm tiết trong cặp thanh. */
export function syllableContourPoints(
  tone: MandarinTone,
  startX: number,
  endX: number,
  topY: number,
  bottomY: number,
  steps = 20,
): string {
  const spanY = bottomY - topY;
  const pts: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const level = toneLevel(tone as Tone, t);
    const x = startX + (endX - startX) * t;
    const y = bottomY - ((level - 1) / 4) * spanY;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return pts.join(" ");
}

export function chooseAltTarget(defaultTarget: PairSide, index: number, flip: boolean): PairSide {
  if (!flip) return defaultTarget;
  return index % 2 === 0 ? (defaultTarget === "a" ? "b" : "a") : defaultTarget;
}
