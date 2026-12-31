import { describe, expect, it } from "vitest";
import {
  formatRecordSeconds,
  normalizeForMatch,
  readingForSentence,
  scoreTranscript,
  sentencesForLang,
  SPEAKING_LANGS,
} from "@/features/speaking/speaking-data";
import { SPEAKING_TEXTS } from "@/features/speaking/speaking-texts";

describe("speaking practice dataset and text hygiene", () => {
  it("provides non-empty curated sentences with readings, translations, and tips for every language", () => {
    for (const meta of SPEAKING_LANGS) {
      const list = sentencesForLang(meta.code);
      expect(list.length, meta.code).toBeGreaterThanOrEqual(5);
      const ids = new Set<string>();
      for (const item of list) {
        expect(ids.has(item.id), item.id).toBe(false);
        ids.add(item.id);
        expect(item.text.trim(), item.id).not.toBe("");
        expect(readingForSentence(item, meta.code).trim(), item.id).not.toBe("");
        expect(item.translation.vi.trim(), item.id).not.toBe("");
        expect(item.translation.en.trim(), item.id).not.toBe("");
        expect(item.tip.vi.trim(), item.id).not.toBe("");
        expect(item.tip.en.trim(), item.id).not.toBe("");
        expect(item.text + item.translation.vi + item.translation.en + item.tip.vi + item.tip.en, item.id).not.toMatch(/[–—]/);
      }
    }
  });

  it("switches English IPA reading between US and UK accents", () => {
    const first = sentencesForLang("en-US")[0]!;
    expect(readingForSentence(first, "en-US")).not.toBe(readingForSentence(first, "en-GB"));
  });

  it("keeps vi and en UI dictionaries aligned with zero en/em dashes", () => {
    const vi = SPEAKING_TEXTS.vi as Record<string, string>;
    const en = SPEAKING_TEXTS.en as Record<string, string>;
    expect(Object.keys(en).sort()).toEqual(Object.keys(vi).sort());
    for (const key of Object.keys(vi)) {
      expect(vi[key], key).not.toBe("");
      expect(en[key], key).not.toBe("");
      expect(vi[key]! + en[key]!, key).not.toMatch(/[–—]/);
    }
  });
});

describe("normalizeForMatch and scoreTranscript", () => {
  it("matches English sentences ignoring case, punctuation, and curly apostrophes", () => {
    expect(normalizeForMatch("I’m still getting-used to it!", "en-US")).toEqual([
      "i'm",
      "still",
      "getting",
      "used",
      "to",
      "it",
    ]);
    const score = scoreTranscript(
      "Could you say that again a little more slowly?",
      "could you say that again a little more slowly",
      "en-US",
    );
    expect(score.hasSpeech).toBe(true);
    expect(score.percent).toBe(100);
    expect(score.missing).toEqual([]);
    expect(score.extra).toEqual([]);
  });

  it("does not double-count repeated words in multiset overlap", () => {
    const score = scoreTranscript("say that again please", "say say say say", "en-GB");
    expect(score.matchedCount).toBe(1);
    expect(score.totalExpected).toBe(4);
    expect(score.percent).toBe(25);
    expect(score.missing).toEqual(["that", "again", "please"]);
    expect(score.extra).toEqual(["say", "say", "say"]);
  });

  it("tokenizes Mandarin Chinese by character and ignores CJK punctuation", () => {
    expect(normalizeForMatch("你好，请问怎么走去地铁站？", "zh-CN")).toEqual([
      "你",
      "好",
      "请",
      "问",
      "怎",
      "么",
      "走",
      "去",
      "地",
      "铁",
      "站",
    ]);
    const partial = scoreTranscript("你好，请问怎么走去地铁站？", "你好请问地铁站", "zh-CN");
    expect(partial.matchedCount).toBe(7);
    expect(partial.totalExpected).toBe(11);
    expect(partial.percent).toBe(64);
    expect(partial.missing).toEqual(["怎", "么", "走", "去"]);
  });

  it("tokenizes Japanese by character and ignores Japanese punctuation", () => {
    const exact = scoreTranscript("駅はどこにありますか。", "駅はどこにありますか", "ja-JP");
    expect(exact.percent).toBe(100);
    expect(exact.missing).toEqual([]);
  });

  it("returns zero percent cleanly for blank speech", () => {
    const empty = scoreTranscript("Hello world", "   ... ", "en-US");
    expect(empty.hasSpeech).toBe(false);
    expect(empty.percent).toBe(0);
    expect(empty.matchedCount).toBe(0);
    expect(empty.missing).toEqual(["hello", "world"]);
  });

  it("formats recording elapsed time as mm:ss", () => {
    expect(formatRecordSeconds(0)).toBe("00:00");
    expect(formatRecordSeconds(9.9)).toBe("00:09");
    expect(formatRecordSeconds(60)).toBe("01:00");
    expect(formatRecordSeconds(-5)).toBe("00:00");
  });
});
