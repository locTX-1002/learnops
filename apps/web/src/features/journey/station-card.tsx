import type { ReactNode } from "react";
import type { DashboardWeek } from "@/features/dashboard/dashboard-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { useWeekTitle } from "@/features/roadmaps/use-week-title";

/** Thẻ của ga tàu đang ghé. `index` bằng số tuần là ga cuối. */
export function StationCard({
  weeks,
  index,
  onLeave,
  children,
}: {
  weeks: DashboardWeek[];
  index: number;
  onLeave: () => void;
  children: ReactNode;
}) {
  const { t } = usePreferences();
  const weekTitle = useWeekTitle();
  const week = weeks[index];
  const left = weeks.filter(({ state }) => state !== "done" && state !== "empty").length;
  const fact = !week
    ? left === 0
      ? t("journey.arrived")
      : t("journey.weeksLeft", { count: left })
    : week.totalCount === 0
      ? t("dashboard.weekEmpty")
      : t("dashboard.itemsDone", { done: week.doneCount, total: week.totalCount });
  return (
    <>
      <strong>{week ? weekTitle(week) : t("journey.final")}</strong>
      <span>{fact}</span>
      {children}
      <button type="button" className="text-link" onClick={onLeave}>
        {t("journey.goBack")}
      </button>
    </>
  );
}
