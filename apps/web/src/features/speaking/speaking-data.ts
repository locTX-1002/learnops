import type { Locale } from "@/i18n";

export type SpeakingLang = "en-US" | "en-GB" | "zh-CN" | "ja-JP";

export interface SpeakingLangMeta {
  code: SpeakingLang;
  label: string;
  shortLabel: string;
  group: "en" | "zh" | "ja";
  bcp47Note: Record<Locale, string>;
}

export const SPEAKING_LANGS: readonly SpeakingLangMeta[] = [
  {
    code: "en-US",
    label: "English (US)",
    shortLabel: "EN-US",
    group: "en",
    bcp47Note: {
      vi: "Giọng Mỹ (en-US)",
      en: "US English (en-US)",
    },
  },
  {
    code: "en-GB",
    label: "English (UK)",
    shortLabel: "EN-GB",
    group: "en",
    bcp47Note: {
      vi: "Giọng Anh (en-GB)",
      en: "UK English (en-GB)",
    },
  },
  {
    code: "zh-CN",
    label: "中文 (普通话)",
    shortLabel: "中文",
    group: "zh",
    bcp47Note: {
      vi: "Tiếng Trung Phổ thông (zh-CN)",
      en: "Mandarin Chinese (zh-CN)",
    },
  },
  {
    code: "ja-JP",
    label: "日本語",
    shortLabel: "日本語",
    group: "ja",
    bcp47Note: {
      vi: "Tiếng Nhật (ja-JP)",
      en: "Japanese (ja-JP)",
    },
  },
];

export interface SpeakingSentence {
  id: string;
  category: Record<Locale, string>;
  text: string;
  /** IPA (US/GB), Pinyin có dấu thanh, hoặc kana kèm romaji. */
  reading: string;
  readingGb?: string;
  translation: Record<Locale, string>;
  tip: Record<Locale, string>;
}

const ENGLISH_SENTENCES: readonly SpeakingSentence[] = [
  {
    id: "en-1",
    category: { vi: "Hỏi lại", en: "Clarification" },
    text: "Could you say that again a little more slowly?",
    reading: "/kʊd ju seɪ ðæt əˈɡɛn ə ˈlɪtəl mɔr ˈsloʊli/",
    readingGb: "/kʊd juː seɪ ðæt əˈɡɛn ə ˈlɪtəl mɔː ˈsləʊli/",
    translation: {
      vi: "Bạn có thể nói lại chậm hơn một chút được không?",
      en: "Polite way to ask someone to slow down.",
    },
    tip: {
      vi: "Nối nhẹ 'could you' và nhấn vào 'again', 'slowly'.",
      en: "Blend 'could you' smoothly and stress 'again' and 'slowly'.",
    },
  },
  {
    id: "en-2",
    category: { vi: "Giao tiếp", en: "Daily chat" },
    text: "I'm still getting used to the schedule this week.",
    reading: "/aɪm stɪl ˈɡɛtɪŋ juzd tə ðə ˈskɛdʒʊl ðɪs wik/",
    readingGb: "/aɪm stɪl ˈɡɛtɪŋ juːzd tə ðə ˈʃɛdjuːl ðɪs wiːk/",
    translation: {
      vi: "Mình vẫn đang làm quen với lịch trình tuần này.",
      en: "Natural way to talk about adjusting to a routine.",
    },
    tip: {
      vi: "Để ý khác biệt phát âm 'schedule' giữa giọng Mỹ (/sk/) và giọng Anh (/ʃ/).",
      en: "Notice 'schedule' starts with /sk/ in US English and /ʃ/ in UK English.",
    },
  },
  {
    id: "en-3",
    category: { vi: "Gọi món", en: "Ordering" },
    text: "May I have a hot tea with less sugar, please?",
    reading: "/meɪ aɪ hæv ə hɑt ti wɪð lɛs ˈʃʊɡər pliz/",
    readingGb: "/meɪ aɪ hæv ə hɒt tiː wɪð lɛs ˈʃʊɡə pliːz/",
    translation: {
      vi: "Cho mình một ly trà nóng ít đường nhé.",
      en: "Polite order at a cafe or restaurant.",
    },
    tip: {
      vi: "Hạ giọng nhẹ trước dấu phẩy và lên giọng nhẹ ở cuối câu hỏi lịch sự.",
      en: "Pause briefly before 'please' and keep your tone warm at the end.",
    },
  },
  {
    id: "en-4",
    category: { vi: "Công việc", en: "Work" },
    text: "Let me double check the requirements before I start.",
    reading: "/lɛt mi ˈdʌbəl tʃɛk ðə rɪˈkwaɪərmənts bɪˈfɔr aɪ stɑrt/",
    readingGb: "/lɛt mi ˈdʌbəl tʃɛk ðə rɪˈkwaɪəmənts bɪˈfɔː aɪ stɑːt/",
    translation: {
      vi: "Để mình kiểm tra lại yêu cầu trước khi bắt tay vào làm.",
      en: "Useful phrase during meetings or task handoffs.",
    },
    tip: {
      vi: "Nhấn trọng âm vào âm tiết thứ hai của 'requirements' (/rɪˈkwaɪər-/).",
      en: "Put the main stress on the second syllable of 'requirements'.",
    },
  },
  {
    id: "en-5",
    category: { vi: "Hỏi đường", en: "Directions" },
    text: "Excuse me, where is the nearest train station?",
    reading: "/ɪkˈskjuz mi wɛr ɪz ðə ˈnɪrɪst treɪn ˈsteɪʃən/",
    readingGb: "/ɪkˈskjuːz miː weər ɪz ðə ˈnɪərɪst treɪn ˈsteɪʃən/",
    translation: {
      vi: "Xin lỗi, ga tàu gần nhất ở đâu vậy ạ?",
      en: "Classic travel question with clear rhythm.",
    },
    tip: {
      vi: "Lên nhẹ ở 'Excuse me' rồi hạ giọng dần về cuối câu hỏi 'where'.",
      en: "Rise gently on 'Excuse me', then fall at the end of the 'where' question.",
    },
  },
  {
    id: "en-6",
    category: { vi: "Học tập", en: "Study" },
    text: "That makes a lot more sense now, thank you.",
    reading: "/ðæt meɪks ə lɑt mɔr sɛns naʊ θæŋk ju/",
    readingGb: "/ðæt meɪks ə lɒt mɔː sɛns naʊ θæŋk juː/",
    translation: {
      vi: "Giờ thì mình hiểu rõ hơn nhiều rồi, cảm ơn bạn.",
      en: "Great reaction when a concept finally clicks.",
    },
    tip: {
      vi: "Bật rõ âm /s/ ở 'makes' và 'sense', đặt lưỡi giữa hai răng khi đọc /θ/ ở 'thank'.",
      en: "Keep crisp /s/ endings on 'makes' and 'sense', and a soft /θ/ on 'thank'.",
    },
  },
];

const CHINESE_SENTENCES: readonly SpeakingSentence[] = [
  {
    id: "zh-1",
    category: { vi: "Hỏi đường", en: "Directions" },
    text: "你好，请问怎么走去地铁站？",
    reading: "Nǐ hǎo, qǐngwèn zěnme zǒu qù dìtiězhàn?",
    translation: {
      vi: "Xin chào, cho hỏi đi tàu điện ngầm theo đường nào ạ?",
      en: "Hello, excuse me, how do I get to the subway station?",
    },
    tip: {
      vi: "Hai thanh 3 đi liền nhau (nǐ hǎo) đọc biến điệu thành ní hǎo.",
      en: "Tone sandhi: two 3rd tones (nǐ hǎo) shift to ní hǎo in speech.",
    },
  },
  {
    id: "zh-2",
    category: { vi: "Hỏi lại", en: "Clarification" },
    text: "不好意思，你可以再说一遍吗？",
    reading: "Bù hǎoyìsi, nǐ kěyǐ zài shuō yí biàn ma?",
    translation: {
      vi: "Xin lỗi, bạn có thể nói lại một lần nữa không?",
      en: "Sorry, could you say that one more time?",
    },
    tip: {
      vi: "Chữ 一 (yī) đứng trước thanh 4 (biàn) đổi thành thanh 2 (yí).",
      en: "一 (yī) shifts to 2nd tone (yí) before the 4th-tone syllable biàn.",
    },
  },
  {
    id: "zh-3",
    category: { vi: "Gọi món", en: "Ordering" },
    text: "我要一杯热茶，少糖，谢谢。",
    reading: "Wǒ yào yì bēi rè chá, shǎo táng, xièxie.",
    translation: {
      vi: "Cho tôi một ly trà nóng, ít đường, cảm ơn.",
      en: "I'd like a cup of hot tea, less sugar, thank you.",
    },
    tip: {
      vi: "Chữ 一 (yī) trước thanh 1 (bēi) đổi thành thanh 4 (yì); âm 'shǎo' uốn nhẹ đầu lưỡi.",
      en: "一 (yī) shifts to 4th tone (yì) before 1st-tone bēi; curl the tongue gently on shǎo.",
    },
  },
  {
    id: "zh-4",
    category: { vi: "Học tập", en: "Study" },
    text: "我每天晚上练习二十分钟。",
    reading: "Wǒ měitiān wǎnshang liànxí èrshí fēnzhōng.",
    translation: {
      vi: "Mỗi tối mình luyện tập hai mươi phút.",
      en: "I practice for twenty minutes every evening.",
    },
    tip: {
      vi: "Đọc nhẹ thanh ở 'shang' (wǎnshang) và giữ cao độ phẳng ở thanh 1 'fēnzhōng'.",
      en: "Keep 'shang' light and neutral, and hold a flat high pitch on 'fēnzhōng'.",
    },
  },
  {
    id: "zh-5",
    category: { vi: "Công việc", en: "Work" },
    text: "我先检查一下问题，马上回复你。",
    reading: "Wǒ xiān jiǎnchá yíxià wèntí, mǎshàng huífù nǐ.",
    translation: {
      vi: "Mình kiểm tra vấn đề trước rồi phản hồi bạn ngay.",
      en: "I'll check the issue first and get back to you right away.",
    },
    tip: {
      vi: "Đọc liền 'yíxià' tự nhiên, nghỉ ngắn sau dấu phẩy trước khi sang 'mǎshàng'.",
      en: "Say 'yíxià' smoothly and take a short breath at the comma before 'mǎshàng'.",
    },
  },
  {
    id: "zh-6",
    category: { vi: "Giao tiếp", en: "Daily chat" },
    text: "原来如此，我现在明白了。",
    reading: "Yuánlái rúcǐ, wǒ xiànzài míngbai le.",
    translation: {
      vi: "À ra là vậy, giờ mình hiểu rồi.",
      en: "I see, that makes sense now.",
    },
    tip: {
      vi: "Giữ thanh nhẹ ở 'bai' và 'le' để câu nghe tự nhiên, không bị cứng.",
      en: "Keep 'bai' and 'le' unstressed so the ending sounds relaxed and natural.",
    },
  },
];

const JAPANESE_SENTENCES: readonly SpeakingSentence[] = [
  {
    id: "ja-1",
    category: { vi: "Hỏi lại", en: "Clarification" },
    text: "すみません、もう少しゆっくり話してください。",
    reading: "すみません、もうすこしゆっくりはなしてください。(Sumimasen, mō sukoshi yukkuri hanashite kudasai.)",
    translation: {
      vi: "Xin lỗi, bạn có thể nói chậm hơn một chút được không?",
      en: "Excuse me, could you speak a little more slowly?",
    },
    tip: {
      vi: "Kéo đủ trường âm ở 'mō' (もう) và ngắt âm nhỏ rõ ở 'yukkuri' (っ).",
      en: "Hold the long vowel in 'mō' (もう) and give a clear pause on the small っ in 'yukkuri'.",
    },
  },
  {
    id: "ja-2",
    category: { vi: "Hỏi đường", en: "Directions" },
    text: "駅はどこにありますか。",
    reading: "えきはどこにありますか。(Eki wa doko ni arimasu ka.)",
    translation: {
      vi: "Nhà ga ở đâu vậy ạ?",
      en: "Where is the train station?",
    },
    tip: {
      vi: "Âm 'su' trong 'arimasu' đọc rất khẽ gần như /arimas ka/.",
      en: "The 'u' in 'arimasu' is nearly silent, sounding close to /arimas ka/.",
    },
  },
  {
    id: "ja-3",
    category: { vi: "Gọi món", en: "Ordering" },
    text: "温かいお茶を一つください。",
    reading: "あたたかいおちゃをひとつください。(Atatakai ocha o hitotsu kudasai.)",
    translation: {
      vi: "Cho tôi một phần trà nóng nhé.",
      en: "One hot tea, please.",
    },
    tip: {
      vi: "Giữ nhịp đều từng mora và làm mềm chữ 'i' ở cuối 'hitotsu' / 'kudasai'.",
      en: "Keep each mora even in length and devoice the 'u' lightly in 'hitotsu'.",
    },
  },
  {
    id: "ja-4",
    category: { vi: "Học tập", en: "Study" },
    text: "毎日二十分だけ声に出して練習します。",
    reading: "まいにちにじゅっぷんだけこえにだしてれんしゅうします。(Mainichi nijuppun dake koe ni dashite renshū shimasu.)",
    translation: {
      vi: "Mỗi ngày mình luyện nói thành tiếng hai mươi phút thôi.",
      en: "I practice speaking out loud for just twenty minutes a day.",
    },
    tip: {
      vi: "Chú ý âm ngắt 'nijuppun' (っ) và kéo dài trường âm 'renshū' (しゅう).",
      en: "Watch the geminate pause in 'nijuppun' and the long 'ū' in 'renshū'.",
    },
  },
  {
    id: "ja-5",
    category: { vi: "Công việc", en: "Work" },
    text: "確認してから、もう一度連絡します。",
    reading: "かくにんしてから、もういちどれんらくします。(Kakunin shite kara, mō ichido renraku shimasu.)",
    translation: {
      vi: "Để mình kiểm tra xong rồi sẽ liên lạc lại nhé.",
      en: "I'll check it and contact you again.",
    },
    tip: {
      vi: "Lướt nhẹ chữ 'i' trong 'shite' và hạ giọng cuối câu 'shimasu'.",
      en: "Lightly devoice the 'i' in 'shite' and finish 'shimasu' calmly.",
    },
  },
  {
    id: "ja-6",
    category: { vi: "Giao tiếp", en: "Daily chat" },
    text: "とても分かりやすかったです、ありがとうございます。",
    reading: "とてもわかりやすかったです、ありがとうございます。(Totemo wakariyasukatta desu, arigatō gozaimasu.)",
    translation: {
      vi: "Dễ hiểu lắm ạ, cảm ơn bạn nhiều.",
      en: "That was very easy to understand, thank you.",
    },
    tip: {
      vi: "Tách nhẹ cụm dài thành 'wakari-yasukatta desu' để không hụt hơi.",
      en: "Chunk the long word gently as 'wakari / yasukatta desu' to keep your breath steady.",
    },
  },
];

export function sentencesForLang(lang: SpeakingLang): readonly SpeakingSentence[] {
  if (lang === "zh-CN") return CHINESE_SENTENCES;
  if (lang === "ja-JP") return JAPANESE_SENTENCES;
  return ENGLISH_SENTENCES;
}

export function readingForSentence(sentence: SpeakingSentence, lang: SpeakingLang): string {
  if (lang === "en-GB" && sentence.readingGb) return sentence.readingGb;
  return sentence.reading;
}

export function langMeta(lang: SpeakingLang): SpeakingLangMeta {
  return SPEAKING_LANGS.find((entry) => entry.code === lang) ?? SPEAKING_LANGS[0]!;
}

/** Chuyển câu sang danh sách đơn vị so khớp (từ với tiếng Anh, ký tự với tiếng Trung và Nhật). */
export function normalizeForMatch(text: string, lang: SpeakingLang): string[] {
  const cleaned = text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[-–—]/g, " ")
    .replace(/[^\p{L}\p{N}'\s]/gu, " ")
    .trim();

  if (!cleaned) return [];

  if (lang === "zh-CN" || lang === "ja-JP") {
    return [...cleaned.replace(/[\s']/g, "")];
  }

  return cleaned
    .split(/\s+/)
    .map((word) => word.replace(/^'+|'+$/g, ""))
    .filter(Boolean);
}

export interface TokenFeedback {
  token: string;
  matched: boolean;
}

export interface TranscriptScore {
  hasSpeech: boolean;
  percent: number;
  matchedCount: number;
  totalExpected: number;
  tokens: TokenFeedback[];
  missing: string[];
  extra: string[];
}

/**
 * So khớp phần trăm trùng lặp giữa câu mẫu và văn bản trình duyệt nghe được (dạng multiset để không cộng trùng từ lặp).
 * Hoàn toàn tất định trên máy người dùng, không gửi lên máy chủ.
 */
export function scoreTranscript(expected: string, spoken: string, lang: SpeakingLang): TranscriptScore {
  const expectedTokens = normalizeForMatch(expected, lang);
  const spokenTokens = normalizeForMatch(spoken, lang);

  if (expectedTokens.length === 0) {
    return {
      hasSpeech: spokenTokens.length > 0,
      percent: 0,
      matchedCount: 0,
      totalExpected: 0,
      tokens: [],
      missing: [],
      extra: spokenTokens,
    };
  }

  const remaining = new Map<string, number>();
  for (const token of spokenTokens) {
    remaining.set(token, (remaining.get(token) ?? 0) + 1);
  }

  let matchedCount = 0;
  const tokens: TokenFeedback[] = [];
  const missing: string[] = [];

  for (const token of expectedTokens) {
    const count = remaining.get(token) ?? 0;
    if (count > 0) {
      remaining.set(token, count - 1);
      matchedCount += 1;
      tokens.push({ token, matched: true });
    } else {
      tokens.push({ token, matched: false });
      missing.push(token);
    }
  }

  const extra: string[] = [];
  for (const [token, count] of remaining.entries()) {
    for (let i = 0; i < count; i += 1) {
      extra.push(token);
    }
  }

  return {
    hasSpeech: spokenTokens.length > 0,
    percent: Math.round((matchedCount / expectedTokens.length) * 100),
    matchedCount,
    totalExpected: expectedTokens.length,
    tokens,
    missing,
    extra,
  };
}

export function formatRecordSeconds(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}
