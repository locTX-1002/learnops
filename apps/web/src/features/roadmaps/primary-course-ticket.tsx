"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "./actions-menu";
import { studyHref } from "./course-data";
import styles from "./courses-hero.module.css";
import type { RoadmapSummary, RoadmapTemplate } from "./roadmap-data";
import type { useCourseActions } from "./use-course-actions";
import { useCourseStatus } from "./use-course-status";

/** Vé khóa chính nằm gối lên cảnh ga đêm: một dòng tiến độ, một nút học tiếp, không lặp số tuần. */
export function PrimaryCourseTicket({
  roadmap,
  template,
  actions,
}: {
  roadmap: RoadmapSummary;
  template: RoadmapTemplate | undefined;
  actions: ReturnType<typeof useCourseActions>;
}) {
  const { t } = usePreferences();
  const statusOf = useCourseStatus();
  const { id, title, status, nextStep, doneCount, totalCount } = roadmap;
  const percent = roadmap.percent ?? 0;
  const titleId = `primary-course-${id}`;

  const weekLabel =
    status === "studying" && nextStep
      ? template
        ? t("courses.weekProgress", { current: nextStep.weekPosition, total: template.weekCount })
        : t("courses.weekOnly", { current: nextStep.weekPosition })
      : null;
  const progressText = weekLabel ? `${weekLabel} · ${statusOf(roadmap)}` : statusOf(roadmap);

  const nextLessonName = nextStep ? (nextStep.title ?? t("homework.title")) : null;
  const continueText = nextLessonName
    ? t("courses.continueLesson", { lesson: nextLessonName })
    : t("journey.continue");

  return (
    <article
      className={`${styles.activeTicket} ${styles.paperGrain}`}
      aria-label={t("courses.primaryLabel")}
      data-status={status}
    >
      <div className={styles.sweepWrap} aria-hidden="true">
        <div className={styles.headlightSweep} />
      </div>
      <div className={styles.ticketBody}>
        <div className={styles.ticketHead}>
          <h2 id={titleId} className={styles.ticketTitle}>
            <Link href={`/roadmaps/${id}`}>{title}</Link>
          </h2>
          <ActionsMenu id={`menu-${id}`} label={t("roadmap.actionsFor", { name: title })}>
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

        <div className={styles.progressLine}>
          <p>{progressText}</p>
          <progress className={styles.railProgress} value={percent} max={100} aria-hidden="true" />
        </div>

        <div className={styles.ticketCtaRow}>
          {status === "paused" ? (
            <button
              type="button"
              className={styles.btnPrimary}
              aria-describedby={titleId}
              aria-disabled={actions.busy}
              onClick={() => void actions.resume(roadmap)}
            >
              {continueText}
            </button>
          ) : nextStep ? (
            <Link className={styles.btnPrimary} href={studyHref(roadmap)} aria-describedby={titleId}>
              {continueText}
            </Link>
          ) : (
            <Link className={styles.btnPrimary} href={`/roadmaps/${id}`} aria-describedby={titleId}>
              {t("courses.openRoadmap")}
            </Link>
          )}
        </div>
      </div>

      <div className={styles.ticketStub}>
        <div className={styles.stubMeta}>
          <span className={styles.stubNum}>{percent}%</span>
          <p className={styles.stubSub}>
            {totalCount > 0
              ? t("dashboard.itemsDone", { done: doneCount, total: totalCount })
              : t("courses.progressLabel")}
          </p>
        </div>
        <Link className={styles.btnQuiet} href={`/roadmaps/${id}`}>
          {t("courses.viewRoadmap")}
        </Link>
        <span className={styles.serratedRight} aria-hidden="true" />
      </div>
    </article>
  );
}
