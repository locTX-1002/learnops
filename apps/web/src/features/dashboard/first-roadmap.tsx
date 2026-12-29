"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { CreateRoadmap } from "@/features/roadmaps/create-roadmap";
import type { DashboardWeek } from "./dashboard-data";
import { RoadmapRope } from "./roadmap-rope";

/** Chưa có gì được gỡ: cả sợi dây còn rối. */
const UNTOUCHED: DashboardWeek[] = [1, 2, 3].map((position) => ({
  id: `trong-${position}`,
  position,
  name: null,
  state: "todo",
  percent: 0,
  doneCount: 0,
  totalCount: 1,
}));

/** Có khóa nhưng khóa nào cũng đang tạm dừng: mời học lại, không mời tạo lộ trình đầu tiên. */
export function AllPaused() {
  const { t } = usePreferences();
  return (
    <section className="roadmap">
      <h2>{t("dashboard.pausedTitle")}</h2>
      <p>{t("dashboard.pausedBody")}</p>
      <p>
        <Link className="button" href="/roadmaps">
          {t("courses.seeAll")}
        </Link>
      </p>
    </section>
  );
}

export function FirstRoadmap({ onCreated }: { onCreated: () => Promise<void> }) {
  const { t } = usePreferences();
  return (
    <section className="roadmap">
      <h2>{t("dashboard.emptyTitle")}</h2>
      <p>{t("dashboard.emptyBody")}</p>
      <RoadmapRope weeks={UNTOUCHED} currentWeekId="trong-1" color={1} />
      <CreateRoadmap submitLabel={t("dashboard.createFirst")} onCreated={onCreated} />
      <p>
        <Link href="/roadmaps">{t("roadmaps.chooseTemplate")}</Link>
      </p>
    </section>
  );
}
