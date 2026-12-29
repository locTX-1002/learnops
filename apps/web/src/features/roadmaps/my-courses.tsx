"use client";

import Link from "next/link";
import { TrackProgress } from "@/features/journey/track-progress";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "./actions-menu";
import { studyHref } from "./course-data";
import { ropeColor, type RoadmapSummary } from "./roadmap-data";
import type { useCourseActions } from "./use-course-actions";
import { useCourseStatus } from "./use-course-status";

/** Khóa của bạn: mỗi khóa một đường ray, trạng thái, và một nút để học tiếp đúng chỗ. */
export function MyCourses({
  roadmaps,
  actions,
}: {
  roadmaps: RoadmapSummary[];
  actions: ReturnType<typeof useCourseActions>;
}) {
  const { t } = usePreferences();
  const statusOf = useCourseStatus();
  const ids = roadmaps.map(({ id }) => id);
  return (
    <section className="my-courses" aria-labelledby="my-courses-title">
      <h2 id="my-courses-title">{t("courses.mine")}</h2>
      <ul>
        {roadmaps.map((roadmap) => {
          const { id, title, status, nextStep } = roadmap;
          return (
            <li key={id} data-status={status}>
              <div className="course-head">
                <h3 id={`course-${id}`}>
                  <Link href={`/roadmaps/${id}`}>{title}</Link>
                </h3>
                <p>{statusOf(roadmap)}</p>
                <ActionsMenu id={`menu-${id}`} label={t("roadmap.actionsFor", { name: title })}>
                  {status === "studying" && (
                    <button type="button" onClick={() => void actions.pause(roadmap)}>
                      {t("courses.pause")}
                    </button>
                  )}
                  {roadmap.templateId && status !== "paused" && (
                    <button type="button" onClick={() => void actions.restart(roadmap)}>
                      {t("courses.restart")}
                    </button>
                  )}
                  <Link href={`/roadmaps/${id}`}>{t("courses.openRoadmap")}</Link>
                </ActionsMenu>
              </div>
              <TrackProgress percent={roadmap.percent ?? 0} color={ropeColor(ids, id)} />
              <div className="course-next">
                {status === "paused" ? (
                  <button
                    type="button"
                    className="button"
                    aria-describedby={`course-${id}`}
                    aria-disabled={actions.busy}
                    onClick={() => void actions.resume(roadmap)}
                  >
                    {t("journey.continue")}
                  </button>
                ) : (
                  <Link className="button" href={studyHref(roadmap)} aria-describedby={`course-${id}`}>
                    {t(nextStep ? "journey.continue" : "courses.openRoadmap")}
                  </Link>
                )}
                {nextStep && (
                  <p>
                    {t("courses.next", {
                      position: nextStep.weekPosition,
                      name: nextStep.title ?? t("homework.title"),
                    })}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
