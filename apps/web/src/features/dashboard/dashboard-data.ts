import { isHomeworkDue, type WeekHomework } from "@/features/homeworks/homework-data";

import type { CourseStatus, NextStep } from "@/features/roadmaps/course-data";

export type ItemStatus = "todo" | "in_progress" | "done";

export interface DashboardItem {
  id: string;
  title: string;
  status: ItemStatus;
  version: number;
  noteCount: number;
  errorLogCount: number;
}

export interface DashboardWeek {
  id: string;
  position: number;
  name: string | null;
  state: "done" | "current" | "todo" | "empty";
  percent: number | null;
  doneCount: number;
  totalCount: number;
}

/** Ga tàu đỗ, đếm từ 0. Không còn tuần đang học: học hết thì ở ga cuối, chưa có bài nào thì ở ga đầu. */
export function trainStop(weeks: readonly Pick<DashboardWeek, "id" | "totalCount">[], currentWeekId: string | null): number {
  const current = weeks.findIndex((week) => week.id === currentWeekId);
  if (current !== -1) return current;
  return weeks.every((week) => week.totalCount === 0) ? 0 : weeks.length - 1;
}

export interface DashboardRoadmap {
  id: string;
  status: CourseStatus;
  nextStep: NextStep | null;
  title: string;
  percent: number | null;
  doneCount: number;
  totalCount: number;
  currentWeek: {
    id: string;
    position: number;
    name: string | null;
    homework?: WeekHomework | null;
    items: DashboardItem[];
  } | null;
  weeks: DashboardWeek[];
}

export interface StudyDayCount {
  date: string;
  count: number;
}

export interface StudyActivity {
  currentStreakDays: number;
  longestStreakDays: number;
  activeDaysLast84Days: number;
  actionsLast7Days: number;
  days: StudyDayCount[];
}

export interface DashboardData {
  roadmaps: DashboardRoadmap[];
  errorLogsLast7Days: number;
  studyActivity?: StudyActivity | null;
}

export interface SavedItem {
  id: string;
  status: ItemStatus;
  version: number;
  weekPercent: number;
  roadmapPercent: number;
}

/** Ghi kết quả đổi trạng thái vào dữ liệu đang hiện. Phần trăm lấy từ API, không tự tính (BR-21). */
export function applySavedItem(data: DashboardData, saved: SavedItem): DashboardData {
  return {
    ...data,
    roadmaps: data.roadmaps.map((roadmap) => {
      const week = roadmap.currentWeek;
      const before = week?.items.find((item) => item.id === saved.id);
      if (!week || !before) return roadmap;
      const change = Number(saved.status === "done") - Number(before.status === "done");
      return {
        ...roadmap,
        percent: saved.roadmapPercent,
        doneCount: roadmap.doneCount + change,
        currentWeek: {
          ...week,
          items: week.items.map((item) =>
            item.id === saved.id ? { ...item, status: saved.status, version: saved.version } : item,
          ),
        },
        weeks: roadmap.weeks.map((entry) => {
          if (entry.id !== week.id) return entry;
          const doneCount = entry.doneCount + change;
          const state = doneCount === entry.totalCount && !isHomeworkDue(week) ? "done" : "current";
          return { ...entry, percent: saved.weekPercent, doneCount, state };
        }),
      };
    }),
  };
}
