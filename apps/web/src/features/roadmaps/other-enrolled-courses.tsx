"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "./actions-menu";
import { studyHref } from "./course-data";
import switchStyles from "./course-switch.module.css";
import styles from "./courses-hero.module.css";
import { ProblemMessage } from "./problem-message";
import type { RoadmapSummary } from "./roadmap-data";
import type { useCourseActions } from "./use-course-actions";
import { useCourseStatus } from "./use-course-status";

/** Các khóa đang học hoặc tạm dừng khác: dạng cuống vé thấp cùng chất giấy với vé chính. */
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
      <ul className={`${styles.otherList} ${switchStyles.tones}`}>
        {roadmaps.map((roadmap) => {
          const { id, title, status, nextStep, doneCount, totalCount } = roadmap;
          const hasError = Boolean(actions.problem && actions.problemTarget === id);
          return (
            <li key={id} className={`${styles.otherRow} ${styles.paperGrain}`} data-status={status} data-course={roadmap.templateId ?? undefined}>
              <div className={styles.otherMain}>
                <div className={styles.otherInfo}>
                  <h3 id={`course-${id}`} className={styles.otherTitle}>
                    <Link href={`/roadmaps/${id}`}>{title}</Link>
                  </h3>
                  <span className={styles.otherMeta}>
                    {statusOf(roadmap)}
                    {totalCount > 0 ? ` · ${t("dashboard.itemsDone", { done: doneCount, total: totalCount })}` : ""}
                  </span>
                  <progress className={styles.otherProgress} value={roadmap.percent ?? 0} max={100} aria-hidden="true" />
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
              </div>
              {hasError && actions.problem && (
                <div className={styles.inlineAlert}>
                  <ProblemMessage problem={actions.problem} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
