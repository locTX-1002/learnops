import type { DashboardWeek, ItemStatus } from "@/features/dashboard/dashboard-data";

export interface RoadmapItem {
  id: string;
  position: number;
  title: string;
  status: ItemStatus;
  version: number;
  noteCount: number;
  errorLogCount: number;
}

export interface RoadmapWeek {
  id: string;
  position: number;
  name: string | null;
  version: number;
  percent: number | null;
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
  title: string;
  percent: number | null;
  doneCount: number;
  totalCount: number;
}

export interface RoadmapTemplate {
  id: string;
  title: string;
  description: string;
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

/** Tuần hiện tại là tuần đầu tiên còn mục chưa xong, giống cách API Tổng quan chọn. */
export function toRope(weeks: RoadmapWeek[]): { weeks: DashboardWeek[]; currentWeekId: string | null } {
  const isOpen = (week: RoadmapWeek) => week.items.some((item) => item.status !== "done");
  const currentWeekId = weeks.find(isOpen)?.id ?? null;
  return {
    currentWeekId,
    weeks: weeks.map((week) => ({
      id: week.id,
      position: week.position,
      name: week.name,
      percent: week.percent,
      doneCount: week.items.filter((item) => item.status === "done").length,
      totalCount: week.items.length,
      state:
        week.items.length === 0 ? "empty" : !isOpen(week) ? "done" : week.id === currentWeekId ? "current" : "todo",
    })),
  };
}

export function findItem(roadmap: RoadmapDetail, id: string): RoadmapItem | undefined {
  return roadmap.weeks.flatMap((week) => week.items).find((item) => item.id === id);
}
