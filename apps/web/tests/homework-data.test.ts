import { describe, expect, it } from "vitest";
import { blockingWeek, toSubmissionUrl } from "@/features/homeworks/homework-data";

const week = (position: number, isSubmitted?: boolean) => ({
  position,
  homework: isSubmitted === undefined ? null : { id: `h${position}`, isSubmitted },
});

describe("blockingWeek", () => {
  it("BR-50 tuần đóng vì bài tập chưa nộp gần đầu lộ trình nhất; tuần chứa bài tập đó vẫn mở", () => {
    const weeks = [week(1, true), week(2, false), week(3), week(4, false), week(5)];
    expect(weeks.map(({ position }) => blockingWeek(weeks, position)?.position ?? null)).toEqual([null, null, 2, 2, 2]);
  });

  it("không có bài tập nào thì mọi tuần đều mở", () => {
    const weeks = [week(1), week(2)];
    expect(blockingWeek(weeks, 2)).toBeNull();
  });
});

describe("toSubmissionUrl", () => {
  it("BR-52 chỉ nhận https, dán thiếu phần đầu thì tự thêm", () => {
    expect(toSubmissionUrl(" github.com/a/b ")).toBe("https://github.com/a/b");
    expect(toSubmissionUrl("https://a.com")).toBe("https://a.com");
    for (const wrong of ["", "http://a.com", "javascript:alert(1)", "https://a b.com", `https://a.com/${"x".repeat(2000)}`]) {
      expect(toSubmissionUrl(wrong)).toBeNull();
    }
  });
});
