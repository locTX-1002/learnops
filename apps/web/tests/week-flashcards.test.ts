import { describe, expect, it } from "vitest";
import {
  checkTypedAnswer,
  cleanMarkdownInline,
  detectCardVoice,
  extractFallbackCard,
  extractQuickCheckCards,
  extractTableCards,
  extractWeekFlashcards,
} from "@/features/roadmaps/week-flashcard-extractor";

describe("cleanMarkdownInline", () => {
  it("strips bold, italic, links and code ticks while preserving identifiers", () => {
    expect(cleanMarkdownInline("**Hello** *world* with [link](https://example.com) and `user_id`")).toBe(
      "Hello world with link and user_id",
    );
  });
});

describe("detectCardVoice", () => {
  it("detects Japanese kana, Chinese hanzi, and explicit English phrases safely", () => {
    expect(detectCardVoice("あ い う え お")).toEqual({ text: "あ い う え お", lang: "ja-JP" });
    expect(detectCardVoice("你好！/ 您好！")).toEqual({ text: "你好！", lang: "zh-CN" });
    expect(detectCardVoice("妈 (mā)")).toEqual({ text: "妈", lang: "zh-CN" });
    expect(detectCardVoice("Excuse me, could you tell me the way to…?", true)).toEqual({
      text: "Excuse me, could you tell me the way to?",
      lang: "en-US",
    });
    expect(detectCardVoice("Xin chào bạn", true)).toBeNull();
    expect(detectCardVoice("docker compose up -d", true)).toBeNull();
    expect(detectCardVoice("plain heading without flag", false)).toBeNull();
  });
});

describe("chọn đúng đoạn chữ và đúng ngôn ngữ để đọc", () => {
  it("câu hỏi tiếng Việt lẫn chữ Trung hoặc Nhật: chỉ đọc đoạn chữ nước ngoài", () => {
    expect(detectCardVoice("Từ **越南** có nghĩa là gì?")).toEqual({ text: "越南", lang: "zh-CN" });
    expect(detectCardVoice("Đổi câu *今天很冷，我不去。* sang câu hỏi với 吗 thế nào?")).toEqual({ text: "今天很冷，我不去。", lang: "zh-CN" });
    expect(detectCardVoice("Why does *ドアを あけたら、ねこが いました* use たら?")).toEqual({ text: "ドアを あけたら、ねこが いました", lang: "ja-JP" });
  });

  it("câu hỏi dài hơn 90 ký tự vẫn đọc được từ nằm trong đó", () => {
    expect(detectCardVoice(`${"Bạn hãy giải thích thật kỹ ".repeat(5)}**你好** nghĩa là gì?`)?.text).toBe("你好");
  });

  it("Kanji đứng một mình trong khóa tiếng Nhật dùng giọng Nhật; khóa tiếng Trung vẫn dùng giọng Trung", () => {
    const kanji = { id: "k", title: "Kanji", descriptionMd: "| Chữ Hán | Nghĩa |\n| --- | --- |\n| 学生 | Học sinh |" };
    const kana = { id: "n", title: "Kana", descriptionMd: "| Ký tự | Cách đọc |\n| --- | --- |\n| あ | a |" };
    expect(extractWeekFlashcards([kanji, kana])[0]?.voice).toEqual({ text: "学生", lang: "ja-JP" });
    expect(extractWeekFlashcards([kanji])[0]?.voice).toEqual({ text: "学生", lang: "zh-CN" });
  });
});

describe("extractTableCards", () => {
  it("extracts Chinese Hanzi/Pinyin/Meaning vocab tables", () => {
    const md = [
      "| Mục đích | Chữ Hán | Pinyin | Nghĩa |",
      "| --- | --- | --- | --- |",
      "| Chào hỏi | 你好！/ 您好！ | Nǐ hǎo! / Nín hǎo! | Xin chào! (bạn / ngài lịch sự) |",
      "| Nói tên | 我叫…… | Wǒ jiào … | Tôi tên là … |",
    ].join("\n");

    const cards = extractTableCards("l1", "Chào hỏi", md);
    expect(cards).toHaveLength(2);
    expect(cards[0]).toMatchObject({
      kind: "vocab",
      front: "你好！/ 您好！",
      hint: "Nǐ hǎo! / Nín hǎo!",
      back: "Xin chào! (bạn / ngài lịch sự)",
      voice: { text: "你好！", lang: "zh-CN" },
      exactMatch: false,
    });
  });

  it("extracts Japanese kana tables with ja-JP voice", () => {
    const md = [
      "| Hàng | Ký tự | Cách đọc | Mẹo tránh nhầm |",
      "| --- | --- | --- | --- |",
      "| Nguyên âm | **あ い う え お** | a · i · u · e · o | Phát âm gọn |",
    ].join("\n");

    const cards = extractTableCards("jp1", "Hiragana", md);
    expect(cards).toHaveLength(1);
    expect(cards[0]?.front).toBe("あ い う え お");
    expect(cards[0]?.back).toBe("a · i · u · e · o");
    expect(cards[0]?.voice?.lang).toBe("ja-JP");
  });

  it("extracts English phrase 2-column tables with en-US voice", () => {
    const md = [
      "| Mục đích | Cụm từ hay dùng |",
      "| --- | --- |",
      "| Mở lời lịch sự | **Excuse me, could you tell me the way to…?** |",
    ].join("\n");

    const cards = extractTableCards("en1", "Directions", md);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      front: "Mở lời lịch sự",
      back: "Excuse me, could you tell me the way to…?",
      voice: { lang: "en-US" },
    });
  });

  it("skips tables inside fenced code blocks", () => {
    const md = "```md\n| A | B |\n| --- | --- |\n| one | two |\n```";
    expect(extractTableCards("code1", "Code", md)).toEqual([]);
  });
});

describe("extractQuickCheckCards", () => {
  it("parses numbered Vietnamese and English quick checks and stops before trailing Video/Read more", () => {
    const md = [
      "# Thử nhanh",
      "",
      "1. Nếu bạn nói *mǎ* thay vì *mā*, nghĩa là gì?",
      "2. Từ **越南** có nghĩa là Việt Nam; vậy người Việt Nam nói thế nào?",
      "",
      "**Đáp án:**",
      "",
      "1. Con ngựa (马).",
      "2. 越南人",
      "",
      "**Video:** [Clip](https://www.youtube.com/watch?v=YLyjnhiDFno)",
    ].join("\n");

    const cards = extractQuickCheckCards("zh1", "Thanh điệu", md);
    expect(cards).toHaveLength(2);
    expect(cards[0]?.back).toBe("Con ngựa (马).");
    expect(cards[1]?.back).toBe("越南人");
    expect(cards[1]?.exactMatch).toBe(true);
  });

  it("supports English Quick check headers", () => {
    const md = "# Quick check\n\n1. What status code for delete?\n\n**Answers:**\n\n1. 204 No Content.\n\n**Read more:**\n\n- link";
    const cards = extractQuickCheckCards("api1", "CRUD", md);
    expect(cards).toEqual([
      expect.objectContaining({
        kind: "check",
        front: "What status code for delete?",
        back: "204 No Content.",
      }),
    ]);
  });
});

describe("extractFallbackCard & extractWeekFlashcards", () => {
  it("falls back to Xong khi / Done when checkpoint for plain lessons", () => {
    const card = extractFallbackCard(
      "plain1",
      "Tạo CRUD",
      "Giải thích.\n\n**Xong khi:** API có đủ 5 endpoint và trả đúng mã trạng thái.",
    );
    expect(card).toMatchObject({
      kind: "checkpoint",
      front: "Tạo CRUD",
      back: "API có đủ 5 endpoint và trả đúng mã trạng thái.",
    });
  });

  it("falls back to first summary paragraph when no checkpoint, table, or check exists", () => {
    const card = extractFallbackCard(
      "sum1",
      "Docker Compose",
      "# Giới thiệu\n\nDocker Compose giúp chạy nhiều container cùng lúc chỉ bằng một file YAML.",
    );
    expect(card).toMatchObject({
      kind: "summary",
      front: "Docker Compose",
      back: "Docker Compose giúp chạy nhiều container cùng lúc chỉ bằng một file YAML.",
    });
  });

  it("returns empty deck for empty week or blank lesson descriptions", () => {
    expect(extractWeekFlashcards([])).toEqual([]);
    expect(extractWeekFlashcards([{ id: "e1", title: "Empty", descriptionMd: null }])).toEqual([]);
    expect(extractWeekFlashcards([{ id: "e2", title: "Blank", descriptionMd: "   \n  " }])).toEqual([]);
  });

  it("deduplicates identical cards and caps the deck size", () => {
    const duplicateTable = "| Word | Meaning |\n| --- | --- |\n| Hello | Xin chào |";
    const deck = extractWeekFlashcards([
      { id: "a", title: "A", descriptionMd: duplicateTable },
      { id: "b", title: "B", descriptionMd: duplicateTable },
    ]);
    expect(deck).toHaveLength(1);
    expect(extractWeekFlashcards(
      Array.from({ length: 12 }, (_, idx) => ({
        id: `l${idx}`,
        title: `Lesson ${idx}`,
        descriptionMd: `# Quick check\n\n1. Q${idx}a?\n2. Q${idx}b?\n3. Q${idx}c?\n\n**Answers:**\n\n1. A${idx}a\n2. A${idx}b\n3. A${idx}c`,
      })),
      10,
    )).toHaveLength(10);
  });
});

describe("checkTypedAnswer", () => {
  it("supports exact and diacritic-tolerant feedback for VI/EN", () => {
    const card = { typedAnswer: "Xin chào! (bạn / ngài)", exactMatch: false };
    expect(checkTypedAnswer("xin chào! (bạn / ngài)", card).match).toBe("exact");
    expect(checkTypedAnswer("Xin chào", card).match).toBe("exact");
    expect(checkTypedAnswer("xin chao", card).match).toBe("near");
    expect(checkTypedAnswer("tạm biệt", card).match).toBe("miss");
  });

  it("enforces exact character feedback for CJK answers", () => {
    const cjk = { typedAnswer: "越南人", exactMatch: true };
    expect(checkTypedAnswer("越南人", cjk).match).toBe("exact");
    expect(checkTypedAnswer("越南人。", cjk).match).toBe("exact");
    expect(checkTypedAnswer("越南", cjk).match).toBe("miss");
    expect(checkTypedAnswer("中国", cjk).match).toBe("miss");
  });
});
