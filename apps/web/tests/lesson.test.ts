import { describe, expect, it } from "vitest";
import { extractYouTubeId, splitAnswers, splitGoal, splitOpening, splitVideo } from "@/features/items/lesson-guide";
import { lessonPlace } from "@/features/items/use-lesson-place";
import type { RoadmapDetail } from "@/features/roadmaps/roadmap-data";
import { plainText } from "@/features/roadmaps/search-text";

const item = (id: string) => ({ id, title: id, status: "todo", version: 1, position: 1, noteCount: 0, errorLogCount: 0 });
const roadmap = {
  weeks: [
    { id: "w1", position: 1, items: [item("a"), item("b")] },
    { id: "w2", position: 2, items: [] },
    { id: "w3", position: 3, items: [item("c")] },
  ],
} as unknown as RoadmapDetail;

describe("splitGoal", () => {
  it("tách đoạn Xong khi, viết hoa chữ đầu và giữ nguyên phần trước, phần sau", () => {
    expect(splitGoal("Lý do.\n\n**Xong khi:** đọc được bảng.\n\n**Đọc thêm:**\n\n- [A](https://a.com)")).toEqual({
      before: "Lý do.",
      goal: "Đọc được bảng.",
      after: "**Đọc thêm:**\n\n- [A](https://a.com)",
    });
  });

  it("nhận cả bản tiếng Anh", () => {
    expect(splitGoal("Why.\n\n**Done when:** it runs.").goal).toBe("It runs.");
  });

  it("mô tả tự viết thì giữ nguyên từng ký tự", () => {
    const own = "Ghi của tôi\n\n\n\nxong khi: nào cũng được";
    expect(splitGoal(own)).toEqual({ before: own, goal: "", after: "" });
  });
});

describe("splitAnswers", () => {
  it("tách đúng danh sách đáp án, giữ câu hỏi và phần sau", () => {
    expect(splitAnswers("# Thử nhanh\n\n1. Hỏi?\n\n**Đáp án:**\n\n1. Đáp.\n\n**Video:** xem")).toEqual({
      before: "# Thử nhanh\n\n1. Hỏi?",
      answers: "1. Đáp.",
      after: "**Video:** xem",
    });
    expect(splitAnswers("Q\n\n**Answers:**\n\n1. A").answers).toBe("1. A");
  });

  it("không có đáp án thì giữ nguyên từng ký tự", () => {
    for (const own of ["A\n\n\n\nB", "A\n\n**Đáp án:**"]) expect(splitAnswers(own)).toEqual({ before: own, answers: "", after: "" });
  });
});

describe("lessonPlace", () => {
  it("cho biết tuần, bài thứ mấy và bài kế", () => {
    expect(lessonPlace(roadmap, "a")).toMatchObject({ week: 1, index: 1, count: 2, next: { id: "b" } });
  });

  it("hết tuần thì bài kế nằm ở tuần sau, bỏ qua tuần trống", () => {
    expect(lessonPlace(roadmap, "b")).toMatchObject({ week: 1, index: 2, next: { id: "c" } });
  });

  it("bài cuối tuần dẫn tới bài tập chưa nộp; bài giữa tuần và bài tập đã nộp thì không", () => {
    const withHomework = (isSubmitted: boolean) =>
      ({ weeks: roadmap.weeks.map((week, i) => (i === 0 ? { ...week, homework: { id: "h1", isSubmitted } } : week)) }) as RoadmapDetail;
    expect(lessonPlace(withHomework(false), "b")!.homeworkId).toBe("h1");
    expect(lessonPlace(withHomework(false), "a")!.homeworkId).toBeNull();
    expect(lessonPlace(withHomework(true), "b")!.homeworkId).toBeNull();
  });

  it("bài cuối thì không còn bài kế; bài không có trong lộ trình thì không đoán", () => {
    expect(lessonPlace(roadmap, "c")).toMatchObject({ week: 3, index: 1, count: 1, next: null });
    expect(lessonPlace(roadmap, "x")).toBeNull();
  });
});

describe("plainText", () => {
  it("bỏ dấu, bỏ hoa, đổi đ thành d", () => {
    expect(plainText("  Tiếng Nhật, Đường ")).toBe("tieng nhat, duong");
  });
});

describe("extractYouTubeId", () => {
  it.each([
    ["https://www.youtube.com/watch?v=YLyjnhiDFno", "YLyjnhiDFno"],
    ["https://www.youtube.com/watch?v=x2-rSnhpw0g&t=42s", "x2-rSnhpw0g"],
    ["https://youtu.be/EhsBVGDWTxs", "EhsBVGDWTxs"],
    ["https://youtu.be/EhsBVGDWTxs?t=10", "EhsBVGDWTxs"],
  ])("nhận link hợp lệ %s", (url, expected) => {
    expect(extractYouTubeId(url)).toBe(expected);
  });

  it.each([
    "https://youtube.com.evil.test/watch?v=YLyjnhiDFno",
    "https://www.youtube.com.evil.test/watch?v=YLyjnhiDFno",
    "https://youtu.be.evil.test/YLyjnhiDFno",
    "https://evil-youtube.com/watch?v=YLyjnhiDFno",
    "https://vimeo.com/12345678901",
    "http://www.youtube.com/watch?v=YLyjnhiDFno",
    "javascript:alert(1)",
    "https://www.youtube.com/embed/YLyjnhiDFno",
    "https://www.youtube.com/shorts/YLyjnhiDFno",
    "https://www.youtube.com/watch?v=short",
    "https://www.youtube.com/watch?v=toolong12345",
    "https://www.youtube.com/watch?v=abcde!@#$%^",
    "https://www.youtube.com/watch?v=YLyjnhiDFno&v=xsg9BDiwiJE",
    "https://youtu.be/YLyjnhiDFno/extra",
    "https://user@www.youtube.com/watch?v=YLyjnhiDFno",
    "https://www.youtube.com:8443/watch?v=YLyjnhiDFno",
  ])("từ chối link không hợp lệ %s", (url) => {
    expect(extractYouTubeId(url)).toBeNull();
  });
});

describe("splitVideo", () => {
  it("tách dòng Video tiếng Việt chuẩn và bỏ khỏi markdown", () => {
    const md = "Mở đầu.\n\n**Video:** [How to Write Acceptance Criteria](https://www.youtube.com/watch?v=YLyjnhiDFno) (7 phút, tiếng Anh)\n\nPhần sau.";
    expect(splitVideo(md)).toEqual({
      video: {
        id: "YLyjnhiDFno",
        title: "How to Write Acceptance Criteria",
        url: "https://www.youtube.com/watch?v=YLyjnhiDFno",
        duration: "7 phút",
        language: "tiếng Anh",
        note: "",
      },
      markdown: "Mở đầu.\n\nPhần sau.",
    });
  });

  it("giữ lại ghi chú sau dấu ngoặc và trước dấu ngoặc", () => {
    const afterNote = splitVideo(
      "**Video:** [Visualising software architecture with the C4 model](https://www.youtube.com/watch?v=x2-rSnhpw0g) (36 phút, tiếng Anh). Người nói là Simon Brown, tác giả C4.",
    );
    expect(afterNote.video).toEqual({
      id: "x2-rSnhpw0g",
      title: "Visualising software architecture with the C4 model",
      url: "https://www.youtube.com/watch?v=x2-rSnhpw0g",
      duration: "36 phút",
      language: "tiếng Anh",
      note: "Người nói là Simon Brown, tác giả C4.",
    });

    const beforeNote = splitVideo(
      "**Video:** [Architectural Decision Records](https://www.youtube.com/watch?v=EhsBVGDWTxs) của IT Man (9 phút, tiếng Việt)",
    );
    expect(beforeNote.video).toEqual({
      id: "EhsBVGDWTxs",
      title: "Architectural Decision Records",
      url: "https://www.youtube.com/watch?v=EhsBVGDWTxs",
      duration: "9 phút",
      language: "tiếng Việt",
      note: "của IT Man",
    });
  });

  it("xử lý bản tiếng Anh chỉ có độ dài và link youtu.be không ngoặc", () => {
    expect(
      splitVideo("**Video:** [How to Write Acceptance Criteria](https://www.youtube.com/watch?v=YLyjnhiDFno) (7 minutes)").video,
    ).toMatchObject({ duration: "7 minutes", language: "", note: "" });

    expect(splitVideo("**Video:** [Intro](https://youtu.be/YLyjnhiDFno)").video).toEqual({
      id: "YLyjnhiDFno",
      title: "Intro",
      url: "https://www.youtube.com/watch?v=YLyjnhiDFno",
      duration: "",
      language: "",
      note: "",
    });
  });

  it("giữ nguyên markdown khi link giả mạo hoặc không phải YouTube", () => {
    for (const md of [
      "**Video:** [Clip giả](https://youtube.com.evil.test/watch?v=YLyjnhiDFno) (7 phút)",
      "**Video:** [Clip khác](https://vimeo.com/123456) (7 phút)",
    ]) {
      expect(splitVideo(md)).toEqual({ video: null, markdown: md });
    }
  });
});

describe("splitOpening", () => {
  it("tách sau đoạn mở đầu và không tách rời tiêu đề đầu trang", () => {
    expect(splitOpening("Mở đầu.\n\n# Mục 1\n\nNội dung.")).toEqual({
      opening: "Mở đầu.",
      rest: "# Mục 1\n\nNội dung.",
    });
    expect(splitOpening("# Tiêu đề\n\nĐoạn đầu.\n\nĐoạn hai.")).toEqual({
      opening: "# Tiêu đề\n\nĐoạn đầu.",
      rest: "Đoạn hai.",
    });
    expect(splitOpening("Chỉ một đoạn.")).toEqual({ opening: "Chỉ một đoạn.", rest: "" });
    expect(splitOpening("   ")).toEqual({ opening: "", rest: "" });
  });
});
