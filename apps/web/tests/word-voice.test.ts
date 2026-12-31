import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pickVoice } from "@/features/play/word-voice";

const pick = (...voices: [name: string, lang: string][]) => pickVoice(voices.map(([name, lang]) => ({ name, lang })), "zh-CN")?.name ?? null;
const pickFor = (lang: string, ...voices: [name: string, lang: string][]) => pickVoice(voices.map(([name, lang]) => ({ name, lang })), lang)?.name ?? null;

describe("chọn giọng đọc tiếng Phổ thông", () => {
  it("Windows: lấy giọng tự nhiên thay cho giọng máy cũ đứng trước", () => {
    expect(pick(["Microsoft Huihui - Chinese (Simplified)", "zh-CN"], ["Microsoft Xiaoxiao Online (Natural)", "zh-CN"])).toBe("Microsoft Xiaoxiao Online (Natural)");
    expect(pick(["Microsoft Huihui", "zh-CN"], ["Google 普通话（中国大陆）", "zh-CN"])).toBe("Google 普通话（中国大陆）");
  });

  it("máy Apple: bỏ giọng vui, lấy Tingting", () => {
    expect(pick(["Eddy (Chinese (China mainland))", "zh-CN"], ["Grandma (Chinese (China mainland))", "zh-CN"], ["Tingting", "zh-CN"])).toBe("Tingting");
  });

  it("không bao giờ lấy tiếng Quảng Đông, giọng Đài Loan, giọng địa phương hay ngôn ngữ khác", () => {
    expect(pick(["Google 粤語（香港）", "zh-HK"], ["Meijia", "zh-TW"], ["Microsoft Xiaobei Online (Natural)", "zh-CN-liaoning"], ["Google US English", "en-US"])).toBeNull();
    expect(pick()).toBeNull();
  });

  it("nhận cả cách ghi zh_CN của Android và cmn-Hans-CN", () => {
    expect(pick(["Chinese China", "zh_CN"])).toBe("Chinese China");
    expect(pick(["Mandarin", "cmn-Hans-CN"])).toBe("Mandarin");
  });

  it("chọn giọng chuẩn cho tiếng Anh (en-US / en-GB) và tiếng Nhật (ja-JP), đúng mã vùng", () => {
    expect(
      pickFor("en-US", ["Albert", "en-US"], ["Microsoft Zira Desktop", "en-US"], ["Microsoft Aria Online (Natural)", "en-US"], ["Google UK English Female", "en-GB"]),
    ).toBe("Microsoft Aria Online (Natural)");
    expect(
      pickFor("en-GB", ["Google US English", "en-US"], ["Daniel", "en-GB"], ["Microsoft Sonia Online (Natural)", "en-GB"]),
    ).toBe("Microsoft Sonia Online (Natural)");
    expect(
      pickFor("ja-JP", ["Kyoko", "ja-JP"], ["Microsoft Nanami Online (Natural)", "ja-JP"], ["Whisper", "ja-JP"]),
    ).toBe("Microsoft Nanami Online (Natural)");
    expect(pickFor("en-US", ["Karen", "en-AU"], ["Rishi", "en-IN"])).toBeNull();
  });
});

type TestVoice = { name: string; lang: string; voiceURI: string; localService: boolean };
type Spoken = { text: string; voice: TestVoice; rate: number; onerror: (event: { error: string }) => void };

describe("giữ một giọng cho mỗi ngôn ngữ và thử lại khi hỏng", () => {
  const voice = (name: string, lang: string, localService: boolean): TestVoice => ({ name, lang, voiceURI: `uri:${name}`, localService });
  const huihui = voice("Microsoft Huihui", "zh-CN", true);
  const xiaoxiao = voice("Microsoft Xiaoxiao Online (Natural)", "zh-CN", false);
  let voices: TestVoice[] = [];
  let spoken: Spoken[] = [];
  let play: typeof import("@/features/play/word-voice");
  const names = () => spoken.map((item) => item.voice.name);

  beforeEach(async () => {
    vi.resetModules();
    voices = [];
    spoken = [];
    vi.stubGlobal("speechSynthesis", {
      getVoices: () => voices,
      speak: (utterance: Spoken) => spoken.push(utterance),
      cancel: () => undefined,
    });
    vi.stubGlobal("SpeechSynthesisUtterance", class { constructor(readonly text: string) {} });
    play = await import("@/features/play/word-voice");
  });
  afterEach(() => vi.unstubAllGlobals());

  it("giữ giọng đã chọn khi trình duyệt nạp thêm giọng, chỉ đổi khi giọng đó mất", () => {
    voices = [huihui];
    play.speakWord("妈", "zh-CN", () => undefined);
    voices = [xiaoxiao, huihui];
    play.speakWord("麻", "zh-CN", () => undefined);
    voices = [xiaoxiao];
    play.speakWord("马", "zh-CN", () => undefined);
    expect(names()).toEqual([huihui.name, huihui.name, xiaoxiao.name]);
  });

  it("giọng trực tuyến hỏng: đọc lại một lần bằng giọng trên máy rồi giữ giọng đó", () => {
    voices = [xiaoxiao, huihui];
    const onFail = vi.fn();
    play.speakUtterance("妈", "zh-CN", { rate: play.SPEECH_RATE.normal, onFail });
    spoken[0]!.onerror({ error: "network" });
    expect(spoken.map(({ text, voice: used, rate }) => [text, used.name, rate])).toEqual([["妈", xiaoxiao.name, 1], ["妈", huihui.name, 1]]);
    expect(onFail).not.toHaveBeenCalled();
    play.speakWord("马", "zh-CN", onFail);
    expect(names()[2]).toBe(huihui.name);
  });

  it("đọc lại vẫn hỏng, hoặc trình duyệt chặn tiếng, thì báo hỏng đúng một lần", () => {
    voices = [xiaoxiao, huihui];
    const onFail = vi.fn();
    play.speakWord("妈", "zh-CN", onFail);
    spoken[0]!.onerror({ error: "network" });
    spoken[1]!.onerror({ error: "synthesis-failed" });
    expect(spoken).toHaveLength(2);
    expect(onFail).toHaveBeenCalledTimes(1);

    voices = [xiaoxiao, voice("Tingting", "zh-CN", true)];
    const blocked = vi.fn();
    play.speakWord("妈", "zh-CN", blocked);
    spoken[2]!.onerror({ error: "not-allowed" });
    expect(spoken).toHaveLength(3);
    expect(blocked).toHaveBeenCalledTimes(1);
  });

  it("bấm từ khác rồi thì lỗi của từ cũ không đọc lại từ cũ", () => {
    voices = [xiaoxiao, huihui];
    const onFail = vi.fn();
    play.speakWord("妈", "zh-CN", onFail);
    play.speakWord("马", "zh-CN", onFail);
    spoken[0]!.onerror({ error: "network" });
    expect(spoken).toHaveLength(2);
    expect(onFail).not.toHaveBeenCalled();
  });
});
