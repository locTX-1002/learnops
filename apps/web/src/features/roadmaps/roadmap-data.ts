import type { DashboardWeek, ItemStatus } from "@/features/dashboard/dashboard-data";
import type { CourseCategory, CourseLevel, CourseStatus, NextStep } from "./course-data";
import { isHomeworkDue, type WeekHomework } from "@/features/homeworks/homework-data";

export interface RoadmapItem {
  id: string;
  position: number;
  title: string;
  status: ItemStatus;
  version: number;
  noteCount: number;
  errorLogCount: number;
  playKey?: string | null;
}

export interface RoadmapWeek {
  id: string;
  position: number;
  name: string | null;
  version: number;
  percent: number | null;
  homework?: WeekHomework | null;
  items: RoadmapItem[];
}

export interface RoadmapDetail {
  id: string;
  title: string;
  structureVersion: number;
  percent: number | null;
  doneCount: number;
  totalCount: number;
  weeks: RoadmapWeek[];
}

export interface RoadmapSummary {
  id: string;
  /** Khóa mẫu đã tạo ra lộ trình; null là tự tạo (BR-55). */
  templateId: string | null;
  status: CourseStatus;
  nextStep: NextStep | null;
  title: string;
  percent: number | null;
  doneCount: number;
  totalCount: number;
}

export interface RoadmapTemplate {
  id: string;
  title: string;
  description: string;
  category: CourseCategory;
  level: CourseLevel;
  weekCount: number;
  itemCount: number;
  weeks: { name: string; items: { title: string; resourceUrl: string | null }[] }[];
}

export const MAX_TITLE_LENGTH = 200;
export const MAX_WEEK_NAME_LENGTH = 100;

const ROPE_COLORS = 4;

/** Màu dây theo thứ tự tạo (id tăng theo thời gian), nên một lộ trình giữ một màu ở mọi trang. */
export function ropeColor(roadmapIds: string[], id: string): number {
  return Math.max(0, [...roadmapIds].sort().indexOf(id)) % ROPE_COLORS;
}

/**
 * Tuần hiện tại là tuần đầu tiên chưa qua, giống cách API Tổng quan chọn (BR-50): có bài tập thì nộp là qua,
 * không có thì phải xong hết mục. Qua hết rồi thì quay lại tuần đầu tiên còn mục bỏ dở.
 */
export function toRope(weeks: RoadmapWeek[]): { weeks: DashboardWeek[]; currentWeekId: string | null } {
  const hasItemsLeft = (week: RoadmapWeek) => week.items.some((item) => item.status !== "done");
  const isPassed = (week: RoadmapWeek) => week.homework?.isSubmitted ?? !hasItemsLeft(week);
  const currentWeekId = (weeks.find((week) => !isPassed(week)) ?? weeks.find(hasItemsLeft))?.id ?? null;
  const stateOf = (week: RoadmapWeek) => {
    if (week.items.length === 0 && !week.homework) return "empty";
    const isCurrent = week.id === currentWeekId;
    if ((!hasItemsLeft(week) && !isHomeworkDue(week)) || (!isCurrent && isPassed(week))) return "done";
    return isCurrent ? "current" : "todo";
  };
  return {
    currentWeekId,
    weeks: weeks.map((week) => ({
      id: week.id,
      position: week.position,
      name: week.name,
      percent: week.percent,
      doneCount: week.items.filter((item) => item.status === "done").length,
      totalCount: week.items.length,
      state: stateOf(week),
    })),
  };
}

export function findItem(roadmap: RoadmapDetail, id: string): RoadmapItem | undefined {
  return roadmap.weeks.flatMap((week) => week.items).find((item) => item.id === id);
}
