/** Phần của SpeechSynthesisVoice cần để chọn giọng. */
export interface VoiceInfo {
  name: string;
  lang: string;
}

// Máy Apple xếp chung các giọng vui này với giọng đọc thật; chúng đọc méo thanh điệu và ngữ điệu.
const NOVELTY = /^(eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|superstar|trinoids|whisper|wobble|zarvox)\b/i;
const NATURAL = /natural|neural|premium|enhanced|google|siri/i;
const CLEAR_BY_LANG: Record<string, RegExp> = {
  "zh-cn": /xiaoxiao|xiaoyi|yunxi|yunyang|ting-?ting|li-?li|huihui|yaoyao|kangkang/i,
  "en-us": /aria|jenny|guy|samantha|ava|andrew|allison|alex|sara/i,
  "en-gb": /sonia|ryan|libby|daniel|serena|kate|oliver|arthur/i,
  "ja-jp": /nanami|keita|kyoko|otoya|o-ren|haruka|ichiro|ayumi/i,
};

/**
 * Chọn giọng đọc đúng chuẩn của một ngôn ngữ, ưu tiên giọng tự nhiên. Chỉ nhận đúng mã vùng:
 * zh-HK là tiếng Quảng Đông, còn zh-CN-liaoning hay zh-CN-shaanxi là giọng địa phương, học thanh điệu theo sẽ sai.
 */
export function pickVoice<T extends VoiceInfo>(voices: readonly T[], lang: string): T | null {
  const target = normalize(lang);
  const clear = CLEAR_BY_LANG[target];
  const score = ({ name }: T) => (NATURAL.test(name) ? 2 : 0) + (clear?.test(name) ? 1 : 0);
  return voices
    .filter((voice) => normalize(voice.lang) === target && !NOVELTY.test(voice.name))
    .reduce<T | null>((best, voice) => (best && score(best) >= score(voice) ? best : voice), null);
}

/** Chuẩn hóa mã vùng của Android/Safari/Chrome (vd. zh_CN, cmn-Hans-CN, en_US, ja_JP). */
const normalize = (lang: string) =>
  lang
    .toLowerCase()
    .replaceAll("_", "-")
    .replace(/^(cmn|zh)-hans-cn$/, "zh-cn")
    .replace(/^cmn-cn$/, "zh-cn");

/** Tốc độ đọc dùng chung cho mọi màn: đọc thường và đọc chậm. */
export const SPEECH_RATE = { normal: 1, slow: 0.75 } as const;
export type SpeechRate = (typeof SPEECH_RATE)[keyof typeof SPEECH_RATE];

// Giọng đã chọn cho mỗi ngôn ngữ, giữ suốt phiên để bạn không nghe lúc giọng này lúc giọng kia.
const chosenVoice = new Map<string, string>();

function sessionVoice(voices: readonly SpeechSynthesisVoice[], lang: string) {
  const kept = chosenVoice.get(lang);
  const voice =
    voices.find((item) => item.voiceURI === kept && kept !== undefined && normalize(item.lang) === normalize(lang)) ??
    pickVoice(voices, lang);
  if (voice) chosenVoice.set(lang, voice.voiceURI);
  return voice;
}

// Những lỗi mà đổi giọng cũng không giúp được: trình duyệt chặn tiếng, hoặc câu bị dừng chủ động.
const NO_RETRY = new Set(["not-allowed", "canceled", "interrupted"]);

const synth = () => (typeof speechSynthesis === "undefined" ? null : speechSynthesis);

export const hasVoice = (lang: string) => pickVoice(synth()?.getVoices() ?? [], lang) !== null;

/** Trình duyệt nạp danh sách giọng sau khi mở trang. */
export function watchVoices(onChange: () => void) {
  const voices = synth();
  voices?.addEventListener?.("voiceschanged", onChange);
  return () => voices?.removeEventListener?.("voiceschanged", onChange);
}

// Giữ lại câu đang đọc: Chrome từng bỏ dở khi đối tượng này bị dọn khỏi bộ nhớ.
let current: SpeechSynthesisUtterance | null = null;

export interface SpeakOptions {
  rate?: SpeechRate;
  onEnd?: () => void;
  onFail: () => void;
}

/**
 * Đọc một từ hoặc câu ngắn. Trả false khi máy không có giọng phù hợp.
 * Giọng trực tuyến bị lỗi thì thử lại một lần bằng giọng cài sẵn trên máy; vẫn hỏng thì gọi onFail.
 */
export function speakUtterance(text: string, lang: string, options: SpeakOptions) {
  const voices = synth();
  const voice = sessionVoice(voices?.getVoices() ?? [], lang);
  if (!voices || !voice) return false;
  stopSpeaking();
  speakWith(voices, voice, text, lang, options, true);
  return true;
}

function speakWith(
  voices: SpeechSynthesis,
  voice: SpeechSynthesisVoice,
  text: string,
  lang: string,
  options: SpeakOptions,
  mayRetry: boolean,
) {
  const utterance = new SpeechSynthesisUtterance(text);
  Object.assign(utterance, { voice, lang: voice.lang, rate: options.rate ?? SPEECH_RATE.slow });
  utterance.onend = () => {
    if (current === utterance) {
      current = null;
      options.onEnd?.();
    }
  };
  utterance.onerror = (event) => {
    if (current !== utterance) return;
    current = null;
    const backup =
      mayRetry && !NO_RETRY.has(event?.error)
        ? pickVoice(voices.getVoices().filter((item) => item.localService && item.voiceURI !== voice.voiceURI), lang)
        : null;
    if (!backup) return options.onFail();
    chosenVoice.set(lang, backup.voiceURI);
    speakWith(voices, backup, text, lang, options, false);
  };
  current = utterance;
  voices.speak(utterance);
}

/** Đọc một từ. Trả false khi máy không có giọng phù hợp; đọc hỏng giữa chừng thì gọi onFail. */
export function speakWord(text: string, lang: string, onFail: () => void) {
  return speakUtterance(text, lang, { rate: SPEECH_RATE.slow, onFail });
}

export function stopSpeaking() {
  if (!current) return;
  current = null;
  synth()?.cancel();
}
