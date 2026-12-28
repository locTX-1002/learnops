import type { DashboardWeek } from "@/features/dashboard/dashboard-data";
import { isHomeworkDue, type WeekHomework } from "@/features/homeworks/homework-data";
import type { Translate } from "@/i18n";

/** Chữ ngắn sau tên tuần. Xong hết bài mà chưa nộp thì nói thẳng việc còn thiếu, vì 100% dễ hiểu nhầm là đã xong. */
export function weekFact(week: DashboardWeek, { homework }: { homework?: WeekHomework | null }, t: Translate): string {
  if (isHomeworkDue({ homework }) && week.doneCount === week.totalCount) return t("homework.notSubmitted");
  if (week.state === "done") return t("dashboard.weekFinished");
  return week.percent === null ? t("dashboard.weekEmpty") : `${week.percent}%`;
}
