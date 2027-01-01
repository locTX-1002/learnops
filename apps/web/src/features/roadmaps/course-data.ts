import type { RouteWeek } from "@/features/journey/route-layout";
import type { RoadmapSummary, RoadmapTemplate } from "./roadmap-data";

export type CourseCategory = "programming" | "languages";
export type CourseLevel = "beginner" | "intermediate" | "advanced";
export type CourseStatus = "studying" | "paused" | "done";

/** Bài nên học tiếp do API chọn (BR-57). title là null khi tới lượt bài tập của tuần. */
export interface NextStep {
  type: "item" | "homework";
  id: string;
  title: string | null;
  weekPosition: number;
}

/** Nơi mở ra khi bấm "Học tiếp". Hết bài hoặc chưa có mục thì về trang lộ trình. */
export function studyHref({ id, nextStep }: { id: string; nextStep?: NextStep | null }): string {
  if (!nextStep) return `/roadmaps/${id}`;
  return nextStep.type === "homework" ? `/homeworks/${nextStep.id}` : `/items/${nextStep.id}`;
}

/** Lộ trình đại diện cho một khóa mẫu: bản đang học trước, rồi bản sửa gần nhất (BR-56). Danh sách đã xếp mới sửa lên trước. */
export function roadmapOf(roadmaps: RoadmapSummary[], templateId: string): RoadmapSummary | undefined {
  const own = roadmaps.filter((roadmap) => roadmap.templateId === templateId);
  return own.find((roadmap) => roadmap.status !== "paused") ?? own[0];
}

export const LENGTHS = ["short", "medium", "long"] as const;
export type CourseLength = (typeof LENGTHS)[number];

export function lengthOf(weekCount: number): CourseLength {
  if (weekCount <= 6) return "short";
  return weekCount <= 9 ? "medium" : "long";
}

export interface CourseFilter {
  category: string;
  level: string;
  length: string;
}

export const NO_FILTER: CourseFilter = { category: "", level: "", length: "" };

/** Ô để trống là không lọc theo ô đó. */
export function matchesFilter(template: RoadmapTemplate, filter: CourseFilter): boolean {
  return (
    (!filter.category || template.category === filter.category) &&
    (!filter.level || template.level === filter.level) &&
    (!filter.length || lengthOf(template.weekCount) === filter.length)
  );
}

/** Các tuần của khóa mẫu kèm chỗ người học đang đứng. Chưa có lộ trình thì mọi tuần đều chưa học. */
export function weekStates(template: RoadmapTemplate, roadmap: RoadmapSummary | undefined): RouteWeek[] {
  const current = roadmap?.nextStep?.weekPosition ?? 0;
  return template.weeks.map(({ name }, index) => {
    if (roadmap?.status === "done" || index + 1 < current) return { name, state: "done" };
    return { name, state: index + 1 === current ? "current" : "todo" };
  });
}

/** Số thứ tự bài đầu tuần, đếm từ 1 xuyên suốt cả khóa như API xem thử. */
export function firstLessonNumber(template: RoadmapTemplate, weekIndex: number): number {
  return template.weeks.slice(0, weekIndex).reduce((sum, week) => sum + week.items.length, 1);
}

/** Đường dẫn xem thử một bài học của khóa mẫu. */
export const previewHref = (templateId: string, number: number) => `/roadmaps/preview/${templateId}/${number}`;
