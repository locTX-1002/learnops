/** Phần của SpeechSynthesisVoice cần để chọn giọng. */
export interface VoiceInfo {
  name: string;
  lang: string;
}

// Máy Apple xếp chung các giọng vui này với giọng đọc thật; chúng đọc méo thanh điệu.
const NOVELTY = /^(eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i;
const NATURAL = /natural|neural|premium|enhanced|google|siri/i;
const CLEAR = /xiaoxiao|xiaoyi|yunxi|yunyang|ting-?ting|li-?li|huihui|yaoyao|kangkang/i;

/**
 * Chọn giọng đọc đúng chuẩn của một ngôn ngữ, ưu tiên giọng tự nhiên. Chỉ nhận đúng mã vùng:
 * zh-HK là tiếng Quảng Đông, còn zh-CN-liaoning hay zh-CN-shaanxi là giọng địa phương, học thanh điệu theo sẽ sai.
 */
export function pickVoice<T extends VoiceInfo>(voices: readonly T[], lang: string): T | null {
  const score = ({ name }: T) => (NATURAL.test(name) ? 2 : 0) + (CLEAR.test(name) ? 1 : 0);
  return voices
    .filter((voice) => normalize(voice.lang) === lang.toLowerCase() && !NOVELTY.test(voice.name))
    .reduce<T | null>((best, voice) => (best && score(best) >= score(voice) ? best : voice), null);
}

/** Android ghi zh_CN, vài máy ghi cmn-Hans-CN; đều là tiếng Phổ thông. */
const normalize = (lang: string) => lang.toLowerCase().replaceAll("_", "-").replace(/^(cmn|zh)-hans-cn$/, "zh-cn").replace(/^cmn-cn$/, "zh-cn");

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

/** Đọc một từ. Trả false khi máy không có giọng phù hợp; đọc hỏng giữa chừng thì gọi onFail. */
export function speakWord(text: string, lang: string, onFail: () => void) {
  const voices = synth();
  const voice = pickVoice(voices?.getVoices() ?? [], lang);
  if (!voices || !voice) return false;
  stopSpeaking();
  const word = new SpeechSynthesisUtterance(text);
  Object.assign(word, { voice, lang: voice.lang, rate: 0.75 });
  word.onerror = () => {
    if (current === word) onFail();
  };
  current = word;
  voices.speak(word);
  return true;
}

export function stopSpeaking() {
  if (!current) return;
  current = null;
  synth()?.cancel();
}
