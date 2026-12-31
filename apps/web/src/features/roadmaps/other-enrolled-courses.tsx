"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "./actions-menu";
import { studyHref } from "./course-data";
import styles from "./courses-hero.module.css";
import type { RoadmapSummary } from "./roadmap-data";
import type { useCourseActions } from "./use-course-actions";
import { useCourseStatus } from "./use-course-status";

/** Hàng gọn ngay dưới vé khóa chính cho các khóa đang học hoặc tạm dừng khác. */
export function OtherEnrolledCourses({
  roadmaps,
  actions,
  onSelectPrimary,
}: {
  roadmaps: RoadmapSummary[];
  actions: ReturnType<typeof useCourseActions>;
  onSelectPrimary: (id: string) => void;
}) {
  const { t } = usePreferences();
  const statusOf = useCourseStatus();
  if (roadmaps.length === 0) return null;

  return (
    <section className={styles.otherEnrolled} aria-label={t("courses.otherEnrolled")}>
      <ul className={styles.otherList}>
        {roadmaps.map((roadmap) => {
          const { id, title, status, nextStep, doneCount, totalCount } = roadmap;
          return (
            <li key={id} className={styles.otherRow} data-status={status}>
              <div className={styles.otherInfo}>
                <h3 id={`course-${id}`} className={styles.otherTitle}>
                  <Link href={`/roadmaps/${id}`}>{title}</Link>
                </h3>
                <span className={styles.otherMeta}>
                  {statusOf(roadmap)}
                  {totalCount > 0 ? ` · ${t("dashboard.itemsDone", { done: doneCount, total: totalCount })}` : ""}
                </span>
              </div>
              <div className={styles.otherActions}>
                {status === "paused" ? (
                  <button
                    type="button"
                    className={styles.otherContinue}
                    aria-describedby={`course-${id}`}
                    aria-disabled={actions.busy}
                    onClick={() => void actions.resume(roadmap)}
                  >
                    {t("journey.continue")}
                  </button>
                ) : (
                  <Link className={styles.otherContinue} href={studyHref(roadmap)} aria-describedby={`course-${id}`}>
                    {t(nextStep ? "journey.continue" : "courses.openRoadmap")}
                  </Link>
                )}
                <ActionsMenu id={`menu-${id}`} label={t("roadmap.actionsFor", { name: title })}>
                  <button type="button" onClick={() => onSelectPrimary(id)}>
                    {t("courses.makePrimary")}
                  </button>
                  {status === "studying" && (
                    <button type="button" aria-disabled={actions.busy} onClick={() => void actions.pause(roadmap)}>
                      {t("courses.pause")}
                    </button>
                  )}
                  {roadmap.templateId && status !== "paused" && (
                    <button type="button" aria-disabled={actions.busy} onClick={() => void actions.restart(roadmap)}>
                      {t("courses.restart")}
                    </button>
                  )}
                  <Link href={`/roadmaps/${id}`}>{t("courses.openRoadmap")}</Link>
                </ActionsMenu>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
