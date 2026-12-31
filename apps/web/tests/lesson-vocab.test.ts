import { describe, expect, it } from "vitest";
import { detectLessonDomain, extractLessonChars, parseQuickCheck, parseVocabTables } from "../src/features/items/lesson-vocab";

const CHINESE_SAMPLE = `Biết ghép thanh mẫu và vận mẫu.

**Video:** [MandarinFio: Pinyin guide](https://www.youtube.com/watch?v=cdDr-9PC_OE)

| Chữ | Pinyin | Nghĩa |
| --- | --- | --- |
| 去 | qù | đi |
| 女 | nǚ | nữ |
| 四 | sì | số bốn |
| 十 | shí | số mười |

Tập viết 6 nét cơ bản (一, 丨, 丿, ㇏, 丶, 亅).

# Thử nhanh

1. Điểm khác nhau giữa **b/p** là gì?
2. Khi **u** đứng sau **j, q, x** đọc là gì?

**Đáp án:**

1. Sự **bật hơi**: **p** bật hơi mạnh còn **b** không.
2. Luôn đọc là **ü**.
`;

const IT_SAMPLE = `Hiểu khóa ngoại trong EF Core.

| Cột | Ý nghĩa |
| --- | --- |
| FK | khóa ngoại |
| PK | khóa chính |
`;

describe("lesson-vocab parser", () => {
  it("detects Chinese, Japanese, English, and IT lesson domains accurately", () => {
    expect(detectLessonDomain("Thanh mẫu và vận mẫu", CHINESE_SAMPLE)).toBe("chinese");
    expect(detectLessonDomain("Bốn thanh và thanh nhẹ", "Học thanh nhẹ và trợ từ 了 trong câu tiếng Trung (pinyin).")).toBe("chinese");
    expect(detectLessonDomain("Hiragana hàng あ", "| あ | a | nguyên âm |\n| --- | --- | --- |")).toBe("japanese");
    expect(detectLessonDomain("Minimal pairs", "Phân biệt cặp âm /iː/ và /ɪ/ trong Shadowing")).toBe("english");
    expect(detectLessonDomain("Quan hệ một-nhiều", IT_SAMPLE)).toBe("it");
    expect(
      detectLessonDomain(
        "Quan hệ một-nhiều",
        "User story nói ai cần gì và để làm gì. Tham khảo https://learn.microsoft.com/en-us/ef/core/ viết bằng tiếng Anh.",
      ),
    ).toBe("it");
  });

  it("extracts Chinese vocab rows with audio lang and CJK chars while skipping IT tables", () => {
    const rows = parseVocabTables(CHINESE_SAMPLE, "chinese");
    expect(rows).toHaveLength(4);
    expect(rows[0]).toMatchObject({ term: "去", reading: "qù", meaning: "đi", lang: "zh-CN", cjkChars: ["去"], speakText: "去" });
    expect(rows[1]?.reading).toBe("nǚ");
    expect(parseVocabTables(IT_SAMPLE, "it")).toEqual([]);
  });

  it("extracts unique Hanzi characters for inline writing pad", () => {
    const chars = extractLessonChars(CHINESE_SAMPLE, "chinese");
    expect(chars).toContain("去");
    expect(chars).toContain("女");
    expect(chars).toContain("一");
  });

  it("parses # Thử nhanh numbered questions and answers into interactive quiz items", () => {
    const items = parseQuickCheck(CHINESE_SAMPLE);
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({
      number: 1,
      question: "Điểm khác nhau giữa b/p là gì?",
      answer: "Sự bật hơi: p bật hơi mạnh còn b không.",
    });
    expect(items[1]).toEqual({
      number: 2,
      question: "Khi u đứng sau j, q, x đọc là gì?",
      answer: "Luôn đọc là ü.",
    });
  });
});
