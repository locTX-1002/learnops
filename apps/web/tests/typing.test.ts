import { describe, expect, it } from "vitest";
import {
  buildPinyinCandidates,
  convertPinyinNumbers,
  DICTATION_DRILLS,
  diffDictationWords,
  hasExactPinyinTones,
  KANA_DRILLS,
  matchesPinyinInput,
  PINYIN_DRILLS,
  romajiToKana,
} from "@/features/typing/typing-data";
import { TYPING_TEXTS } from "@/features/typing/typing-texts";

describe("Pinyin Rail Typer engine", () => {
  it("converts numbered tones 1-5 and v/u: umlauts accurately", () => {
    expect(convertPinyinNumbers("ni3 hao3")).toBe("nǐ hǎo");
    expect(convertPinyinNumbers("ma1 ma2 ma3 ma4 ma5")).toBe("mā má mǎ mà ma");
    expect(convertPinyinNumbers("lv3")).toBe("lǚ");
    expect(convertPinyinNumbers("lu:3")).toBe("lǚ");
    expect(convertPinyinNumbers("nv3")).toBe("nǚ");
    expect(convertPinyinNumbers("liu2 shui3")).toBe("liú shuǐ");
    expect(convertPinyinNumbers("shuo1")).toBe("shuō");
    expect(convertPinyinNumbers("guo2")).toBe("guó");
  });

  it("matches numbered, marked, and plain pinyin and validates exact tones", () => {
    const drill = PINYIN_DRILLS[0]!;
    expect(matchesPinyinInput("ni3 hao3", drill)).toBe(true);
    expect(matchesPinyinInput("nihao", drill)).toBe(true);
    expect(matchesPinyinInput("nǐ hǎo", drill)).toBe(true);
    expect(hasExactPinyinTones("ni3 hao3", drill)).toBe(true);
    expect(hasExactPinyinTones("ni2 hao3", drill)).toBe(false);
    expect(matchesPinyinInput("xie4 xie4", drill)).toBe(false);
  });

  it("builds deterministic 4-candidate Hanzi arrays containing the answer", () => {
    PINYIN_DRILLS.forEach((drill, idx) => {
      const candidates = buildPinyinCandidates(drill, idx);
      expect(candidates).toHaveLength(4);
      expect(new Set(candidates).size).toBe(4);
      expect(candidates).toContain(drill.hanzi);
    });
  });
});

describe("Kana Typing Express engine", () => {
  it("converts tricky romaji sequences including っ, ん, digraphs, and Katakana long vowels", () => {
    expect(romajiToKana("kitte", "hiragana")).toBe("きって");
    expect(romajiToKana("gakkou", "hiragana")).toBe("がっこう");
    expect(romajiToKana("byouinn", "hiragana")).toBe("びょういん");
    expect(romajiToKana("shinkansenn", "hiragana")).toBe("しんかんせん");
    expect(romajiToKana("pasokonn", "katakana")).toBe("パソコン");
    expect(romajiToKana("ko-hi-", "katakana")).toBe("コーヒー");
    expect(romajiToKana("sute-shonn", "katakana")).toBe("ステーション");
  });

  it("every curated Kana drill converts cleanly from its own romaji hint", () => {
    for (const drill of KANA_DRILLS) {
      expect(romajiToKana(drill.romajiHint, drill.script), drill.id).toBe(drill.kana);
    }
  });
});

describe("English Dictation & Diff engine", () => {
  it("flags exact matches with 100% accuracy", () => {
    const res = diffDictationWords("She checked both tickets before the train arrived.", "she checked both tickets before the train arrived");
    expect(res.isExact).toBe(true);
    expect(res.accuracyPercent).toBe(100);
    expect(res.droppedEndings).toEqual([]);
  });

  it("detects dropped -ed and -s endings alongside missing and extra words", () => {
    const res = diffDictationWords("She checked both tickets.", "She check both really ticket");
    expect(res.isExact).toBe(false);
    expect(res.droppedEndings).toEqual(["checked (-ed)", "tickets (-s)"]);
    expect(res.tokens.some((t) => t.status === "extra" && t.actual === "really")).toBe(true);
    expect(res.tokens.some((t) => t.status === "typo" && t.expected === "checked")).toBe(true);
  });

  it("has valid bilingual datasets and zero en/em dashes in typing texts", () => {
    expect(PINYIN_DRILLS.length).toBeGreaterThanOrEqual(15);
    expect(KANA_DRILLS.length).toBeGreaterThanOrEqual(15);
    expect(DICTATION_DRILLS.length).toBeGreaterThanOrEqual(10);
    const allVi = Object.values(TYPING_TEXTS.vi).join(" ");
    const allEn = Object.values(TYPING_TEXTS.en).join(" ");
    expect(allVi + allEn).not.toMatch(/[–—]/);
  });
});
