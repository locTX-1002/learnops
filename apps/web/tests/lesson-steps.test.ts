import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { splitCheck } from "@/features/items/lesson-guide";
import { lessonPhrases, writableChars } from "@/features/items/lesson-phrases";
import { gradePinyin, isTypeableKana, matchesKana } from "@/features/typing/typing-data";

interface Course {
  id: string;
  weeks: { items: { title: string; descriptionMd: string }[] }[];
}
const TEMPLATES = "../api/src/LearnOps.Api/Modules/Roadmaps/Templates";
const coursesIn = (locale: string) =>
  (JSON.parse(readFileSync(`${TEMPLATES}/roadmap-templates.${locale}.json`, "utf8")) as { items: Course[] }).items;
const lessonsOf = (course: Course) => course.weeks.flatMap((week) => week.items);
const isLanguage = ({ id }: Course) => /english|chinese|japanese/.test(id);

describe.each(["vi", "en"])("khóa mẫu bản %s", (locale) => {
  const courses = coursesIn(locale);

  it("bài IT không bao giờ có phần luyện nói, viết, gõ", () => {
    const lessons = courses.filter((course) => !isLanguage(course)).flatMap(lessonsOf);
    expect(lessons.length).toBeGreaterThan(50);
    expect(lessons.filter(({ descriptionMd }) => lessonPhrases(descriptionMd).length > 0).map(({ title }) => title)).toEqual([]);
  });

  it("khóa ngoại ngữ nào cũng có bài luyện được", () => {
    for (const course of courses.filter(isLanguage)) {
      expect(lessonsOf(course).some(({ descriptionMd }) => lessonPhrases(descriptionMd).length >= 3), course.id).toBe(true);
    }
  });

  it("mọi bài tách được câu hỏi kèm đáp án, và bài giảng không còn lặp lại phần đó", () => {
    for (const { title, descriptionMd } of courses.flatMap(lessonsOf)) {
      const { lecture, questions } = splitCheck(descriptionMd);
      expect(questions.length, title).toBeGreaterThan(0);
      expect(questions.every(({ question, answer }) => question && answer), title).toBe(true);
      expect(lecture, title).not.toMatch(/^#+ (?:Thử nhanh|Quick check)/m);
    }
  });
});

describe("câu mẫu trong bài", () => {
  it("lấy đúng chữ, cách đọc, nghĩa", () => {
    expect(lessonPhrases("- **你好！** (*Nǐ hǎo!*) — Xin chào\n- **谢谢！** (*Xièxie!*) — Cảm ơn")).toEqual([
      { text: "你好！", reading: "Nǐ hǎo!", meaning: "Xin chào", lang: "zh-CN" },
      { text: "谢谢！", reading: "Xièxie!", meaning: "Cảm ơn", lang: "zh-CN" },
    ]);
  });
  it("bỏ qua ví dụ nằm trong khối code", () => {
    expect(lessonPhrases("```\n- **你好！** (*Nǐ hǎo!*) — a\n- **谢谢！** (*Xièxie!*) — b\n```")).toEqual([]);
  });
  it("chữ để tập viết không lặp và không gồm dấu câu", () => {
    expect(writableChars("你好，你们！")).toEqual(["你", "好", "们"]);
  });
});

describe("kiểm tra nhanh", () => {
  const QUIZ = "Mở đầu.\n\n## Thử nhanh\n\n1. Khóa `user_id` là gì?\n2. Hai?\n\n**Đáp án:**\n\n1. Khóa ngoại\n2. Đúng\n\nĐoạn cuối.";
  it("giữ nguyên dấu gạch dưới và phần nằm sau đáp án", () => {
    expect(splitCheck(QUIZ)).toEqual({
      lecture: "Mở đầu.\n\nĐoạn cuối.",
      questions: [
        { question: "Khóa `user_id` là gì?", answer: "Khóa ngoại" },
        { question: "Hai?", answer: "Đúng" },
      ],
    });
  });
  it("thiếu đáp án thì để nguyên bài giảng", () => {
    const missing = QUIZ.replace("\n2. Đúng", "");
    expect(splitCheck(missing)).toEqual({ lecture: missing, questions: [] });
  });
});

describe("chấm phần gõ", () => {
  it.each([
    ["ni3 hao3", "right"],
    ["Nǐ hǎo", "right"],
    ["ni3hao3!", "right"],
    ["ni hao", "tone"],
    ["ni2 hao3", "tone"],
    ["ni3 ha3", "wrong"],
    ["", "wrong"],
  ])("pinyin %s: %s", (typed, grade) => expect(gradePinyin(typed, "Nǐ hǎo!")).toBe(grade));

  it("kana nhận romaji, không nhận câu có Kanji", () => {
    expect(matchesKana("arigatou", "ありがとう。")).toBe(true);
    expect(matchesKana("ko-hi-", "コーヒー")).toBe(true);
    expect(matchesKana("sumimasen", "すみません")).toBe(true);
    expect(matchesKana("arigato", "ありがとう")).toBe(false);
    expect(isTypeableKana("ありがとう。")).toBe(true);
    expect(isTypeableKana("私はランです")).toBe(false);
  });
});
