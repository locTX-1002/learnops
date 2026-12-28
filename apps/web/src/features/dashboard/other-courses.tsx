"use client";

import Link from "next/link";
import { TrackProgress } from "@/features/journey/track-progress";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { studyHref } from "@/features/roadmaps/course-data";
import { ropeColor } from "@/features/roadmaps/roadmap-data";
import type { DashboardRoadmap } from "./dashboard-data";

/** Các khóa đang học còn lại: mỗi khóa một dòng, bấm là học tiếp. */
export function OtherCourses({ roadmaps, ids }: { roadmaps: DashboardRoadmap[]; ids: string[] }) {
  const { t } = usePreferences();
  return (
    <section className="other-courses" aria-labelledby="other-courses-title">
      <h2 id="other-courses-title">{t("dashboard.otherCourses")}</h2>
      <ul>
        {roadmaps.map((roadmap) => (
          <li key={roadmap.id}>
            <h3 id={`roadmap-${roadmap.id}`}>
              <Link href={`/roadmaps/${roadmap.id}`}>{roadmap.title}</Link>
            </h3>
            <TrackProgress percent={roadmap.percent ?? 0} color={ropeColor(ids, roadmap.id)} />
            <strong>{roadmap.percent ?? 0}%</strong>
            <Link className="button" href={studyHref(roadmap)} aria-describedby={`roadmap-${roadmap.id}`}>
              {t("journey.continue")}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
