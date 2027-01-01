import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { COURSE_SIZES, LANDING_TEXTS } from "@/features/landing/landing-texts";

interface Template {
  id: string;
  weeks: { items: unknown[] }[];
}

const { items } = JSON.parse(
  readFileSync(new URL("../../api/src/LearnOps.Api/Modules/Roadmaps/Templates/roadmap-templates.vi.json", import.meta.url), "utf8"),
) as { items: Template[] };

describe("trang giới thiệu", () => {
  it("số tuần và số bài khớp với khóa học thật", () => {
    const real = Object.fromEntries(
      items.map((course) => [course.id, [course.weeks.length, course.weeks.flatMap((week) => week.items).length]]),
    );
    expect(COURSE_SIZES).toEqual(real);
  });

  it("hai ngôn ngữ đủ ba chặng và sáu khóa, không dùng gạch dài", () => {
    for (const text of Object.values(LANDING_TEXTS)) {
      expect(text.stops).toHaveLength(3);
      expect(Object.keys(text.courses).sort()).toEqual(Object.keys(COURSE_SIZES).sort());
      expect(JSON.stringify(text)).not.toMatch(/[–—]/);
    }
  });
});
