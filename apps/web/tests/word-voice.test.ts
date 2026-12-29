import { describe, expect, it } from "vitest";
import { pickVoice } from "@/features/play/word-voice";

const pick = (...voices: [name: string, lang: string][]) => pickVoice(voices.map(([name, lang]) => ({ name, lang })), "zh-CN")?.name ?? null;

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
});
