import type { Locale } from "@/i18n";
import type { Tone } from "./tones";

export const TONE_WORDS: Record<Tone, { pinyin: string; han: string }> = {
  1: { pinyin: "mā", han: "妈" },
  2: { pinyin: "má", han: "麻" },
  3: { pinyin: "mǎ", han: "马" },
  4: { pinyin: "mà", han: "骂" },
  5: { pinyin: "ma", han: "吗" },
};

interface ToneText {
  meaning: string;
  /** Ai chờ ở sân ga, dùng giữa câu. */
  who: string;
  how: string;
  shape: string;
}
interface TrackTexts {
  tones: Record<Tone, ToneText>;
  intro: string;
  lever: string;
  begin: string;
  scene: string;
  mean: (han: string, meaning: string) => string;
  pickUp: (who: string) => string;
  recallHow: string;
  hearTitle: string;
  hearHow: string;
  hearMuted: string;
  noVoice: string;
  first: string;
  dotted: string;
  free: string;
  short: string;
  low: string;
  hump: string;
  right: (pinyin: string, who: string) => string;
  wrong: (got: string, came: string, want: string, shape: string) => string;
  hear: string;
  pick: string;
  shapeButton: (shape: string) => string;
  mute: string;
  unmute: string;
  high: string;
  low5: string;
  firstStation: string;
  lastStation: string;
  arrived: string;
  allRight: string;
  review: (words: string) => string;
  rightAway: string;
  again: (count: number) => string;
}

export const TRACK_TEXTS: Record<Locale, TrackTexts> = {
  vi: {
    tones: {
      1: { meaning: "mẹ", who: "mẹ", how: "Cao và giữ ngang, như ngân một nốt.", shape: "ngang ở trên cao" },
      2: { meaning: "cây gai", who: "cây gai", how: "Từ giữa đi lên cao, như khi hỏi \"hả?\".", shape: "đi lên" },
      3: { meaning: "con ngựa", who: "con ngựa", how: "Xuống thấp rồi mới lên.", shape: "xuống rồi lên" },
      4: { meaning: "mắng", who: "ông hay mắng", how: "Từ cao rơi thẳng xuống, dứt khoát.", shape: "rơi xuống" },
      5: { meaning: "từ để hỏi ở cuối câu", who: "dấu hỏi", how: "Thanh nhẹ: đọc ngắn và nhẹ. Chỉ kẻ một nét ngắn.", shape: "thật ngắn" },
    },
    intro: "Mỗi khe núi là một chữ. Bạn kẻ nét cao thấp ra sao thì tàu kêu lên như vậy. Đẩy cần lên hoặc bấm nút để khởi hành.",
    begin: "Bắt đầu chơi",
    lever: "Cần khởi hành",
    scene: "Đoàn tàu đứng trước khe núi cần kẻ đường ray",
    mean: (han, meaning) => `${han} nghĩa là ${meaning}`,
    pickUp: (who) => `Đón ${who} lên tàu`,
    recallHow: "Lần này không có nét mẫu. Bạn còn nhớ thanh nào không?",
    hearTitle: "Nghe rồi kẻ lại đúng nét",
    hearHow: "Bấm \"Nghe thanh\" để nghe lại.",
    hearMuted: "Bạn đang tắt tiếng, nên câu này hiện chữ thay cho tiếng.",
    noVoice: "Máy bạn chưa có giọng đọc tiếng Trung, nên bạn sẽ nghe tiếng ngân theo thanh.",
    first: "Kéo từ mép trái khe núi sang mép phải, theo nét chấm.",
    dotted: "Kẻ theo nét chấm.",
    free: "Kẻ đường ray qua khe.",
    short: "Nét ngắn quá. Bạn kéo từ mép trái sang tận mép phải nhé.",
    low: "Nét ngang nhưng thấp quá. Thanh 1 phải ngân ở trên cao.",
    hump: "Không thanh nào đi lên rồi xuống như vậy. Bạn kẻ lại nhé.",
    right: (pinyin, who) => `Đúng rồi! Bạn gọi ${pinyin}, ${who} lên tàu.`,
    wrong: (got, came, want, shape) => `Bạn vừa gọi ${got}, nên ${came} ra đón. Muốn gọi ${want}, nét phải ${shape}.`,
    hear: "Nghe thanh",
    pick: "Chọn hình",
    shapeButton: (shape) => `Nét ${shape}`,
    mute: "Tắt tiếng",
    unmute: "Bật tiếng",
    high: "cao",
    low5: "thấp",
    firstStation: "GA XUẤT PHÁT",
    lastStation: "GA PINYIN",
    arrived: "Tàu đã tới ga Pinyin",
    allRight: "Khe nào bạn cũng kẻ đúng ngay lần đầu.",
    review: (words) => `Bạn nên xem lại: ${words}.`,
    rightAway: "đúng ngay",
    again: (count) => `sai ${count} lần`,
  },
  en: {
    tones: {
      1: { meaning: "mother", who: "Mother", how: "High and level, like holding one note.", shape: "level and high" },
      2: { meaning: "hemp", who: "the hemp plant", how: "Rises from the middle, like asking \"huh?\".", shape: "rising" },
      3: { meaning: "horse", who: "the horse", how: "Drops low, then rises.", shape: "falling then rising" },
      4: { meaning: "to scold", who: "the scolding man", how: "Falls sharply from high to low.", shape: "falling" },
      5: { meaning: "a word that ends a question", who: "the question mark", how: "Neutral tone: short and light. Draw just a short line.", shape: "very short" },
    },
    intro: "Each gap is a word. The train sings the line you draw, high or low. Push the lever up or use the button to depart.",
    begin: "Start playing",
    lever: "Departure lever",
    scene: "A train waiting at a gap that needs a track",
    mean: (han, meaning) => `${han} means ${meaning}`,
    pickUp: (who) => `Pick up ${who}`,
    recallHow: "No pattern this time. Which tone was it?",
    hearTitle: "Listen, then draw the same line",
    hearHow: "Select \"Hear the tone\" to listen again.",
    hearMuted: "Sound is off, so this one shows the word instead.",
    noVoice: "Your device has no Chinese voice, so you will hear a hum that follows the tone.",
    first: "Drag from the left edge of the gap to the right edge, along the dots.",
    dotted: "Follow the dots.",
    free: "Draw the track across the gap.",
    short: "That line is too short. Drag from the left edge all the way to the right.",
    low: "Level, but too low. Tone 1 stays up high.",
    hump: "No tone goes up and then down like that. Try again.",
    right: (pinyin, who) => `Correct! You said ${pinyin}, so ${who} gets on.`,
    wrong: (got, came, want, shape) => `You said ${got}, so ${came} came out. For ${want}, the line must be ${shape}.`,
    hear: "Hear the tone",
    pick: "Pick a shape",
    shapeButton: (shape) => `Line: ${shape}`,
    mute: "Mute",
    unmute: "Unmute",
    high: "high",
    low5: "low",
    firstStation: "START",
    lastStation: "PINYIN STATION",
    arrived: "You reached Pinyin Station",
    allRight: "You got every gap right the first time.",
    review: (words) => `Worth another look: ${words}.`,
    rightAway: "right away",
    again: (count) => `missed ${count}×`,
  },
};
