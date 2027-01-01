"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ActionsMenu } from "./actions-menu";
import { previewHref, studyHref } from "./course-data";
import styles from "./courses-hero.module.css";
import { ProblemMessage } from "./problem-message";
import type { RoadmapSummary, RoadmapTemplate } from "./roadmap-data";
import type { useCourseActions } from "./use-course-actions";
import { useCourseStatus } from "./use-course-status";
import { WeekPicker } from "./week-picker";

const MANY_COURSES = 3;

/** Tờ vé của đoàn tàu đang chọn: hiện đủ cho cả khóa đang học lẫn khóa chưa bắt đầu. */
export function PrimaryCourseTicket({
  roadmap,
  template,
  studyingCount,
  week,
  onWeek,
  actions,
}: {
  roadmap: RoadmapSummary | undefined;
  template: RoadmapTemplate | undefined;
  studyingCount: number;
  week: number;
  onWeek: (week: number) => void;
  actions: ReturnType<typeof useCourseActions>;
}) {
  const { t } = usePreferences();
  const statusOf = useCourseStatus();

  const title = roadmap?.title ?? template?.title ?? "";
  const titleId = `primary-course-${roadmap?.id ?? template?.id ?? "none"}`;
  const percent = roadmap?.percent ?? 0;
  const status = roadmap?.status ?? "new";
  const nextStep = roadmap?.nextStep ?? null;
  const doneCount = roadmap?.doneCount ?? 0;
  const totalCount = roadmap?.totalCount ?? 0;
  const ticketScope = template ? `ticket:${template.id}` : null;
  const errorTarget = roadmap ? roadmap.id : ticketScope;
  const isBoarding = Boolean(ticketScope && actions.boarding && actions.activeTarget === ticketScope);
  const showError = Boolean(actions.problem && errorTarget && actions.problemTarget === errorTarget);

  const itemsText = totalCount > 0 ? t("dashboard.itemsDone", { done: doneCount, total: totalCount }) : null;
  const weekLabel =
    roadmap && roadmap.status === "studying" && nextStep
      ? template
        ? t("courses.weekProgress", { current: nextStep.weekPosition, total: template.weekCount })
        : t("courses.weekOnly", { current: nextStep.weekPosition })
      : null;

  const progressLeft = roadmap
    ? [
        weekLabel ?? (roadmap.status === "done" ? t("courses.done") : roadmap.status === "paused" ? t("courses.pausedShort") : null),
        itemsText,
      ]
        .filter(Boolean)
        .join(" · ") || statusOf(roadmap)
    : "";

  const nextLessonName = nextStep ? (nextStep.title ?? t("homework.title")) : null;
  const continueText = nextLessonName ? t("courses.continueLesson", { lesson: nextLessonName }) : t("journey.continue");

  return (
    <article
      className={`${styles.activeTicket} ${styles.paperGrain}`}
      aria-label={t("courses.primaryLabel")}
      data-status={status}
      data-plain={template ? undefined : ""}
    >
      <div className={styles.sweepWrap} aria-hidden="true">
        <div className={styles.headlightSweep} />
      </div>
      <div className={styles.ticketBody}>
        <div className={styles.ticketHead}>
          <h2 id={titleId} className={styles.ticketTitle}>
            {roadmap ? <Link href={`/roadmaps/${roadmap.id}`}>{title}</Link> : title}
          </h2>
          {roadmap && (
            <ActionsMenu id={`menu-${roadmap.id}`} label={t("roadmap.actionsFor", { name: title })}>
              {roadmap.status === "studying" && (
                <button type="button" aria-disabled={actions.busy} onClick={() => void actions.pause(roadmap)}>
                  {t("courses.pause")}
                </button>
              )}
              {roadmap.templateId && roadmap.status !== "paused" && (
                <button type="button" aria-disabled={actions.busy} onClick={() => void actions.restart(roadmap)}>
                  {t("courses.restart")}
                </button>
              )}
              <Link href={`/roadmaps/${roadmap.id}`}>{t("courses.openRoadmap")}</Link>
            </ActionsMenu>
          )}
        </div>

        {roadmap ? (
          <div className={styles.progressLine}>
            <div className={styles.progressHead}>
              <p>{progressLeft}</p>
              {(totalCount > 0 || roadmap.status !== "done") && (
                <span className={styles.progressPct}>{percent}%</span>
              )}
            </div>
            <progress className={styles.railProgress} value={percent} max={100} aria-hidden="true" />
          </div>
        ) : (
          template && (
            <div className={styles.templateInfo}>
              <p className={styles.templateDesc}>{template.description}</p>
              <p className={styles.templateMeta}>
                {t("templates.size", { weeks: template.weekCount, items: template.itemCount })}
              </p>
              {studyingCount >= MANY_COURSES && (
                <p className={styles.ticketNudge}>{t("courses.many", { count: studyingCount })}</p>
              )}
            </div>
          )
        )}

        <div className={styles.ticketCtaRow}>
          {roadmap ? (
            roadmap.status === "paused" ? (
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
              <Link className={styles.btnPrimary} href={`/roadmaps/${roadmap.id}`} aria-describedby={titleId}>
                {t("courses.openRoadmap")}
              </Link>
            )
          ) : (
            template &&
            ticketScope && (
              <>
                <button
                  type="button"
                  className={`${styles.btnPrimary} ${styles.stableBtn}`}
                  aria-describedby={titleId}
                  aria-busy={isBoarding}
                  aria-disabled={actions.busy}
                  onClick={() => void actions.board(template.id, ticketScope)}
                >
                  <span className={styles.btnSizer} aria-hidden="true">
                    {t("courses.startCourse")}
                  </span>
                  <span className={styles.btnSizer} aria-hidden="true">
                    {t("courses.preparingCourse")}
                  </span>
                  <span className={styles.btnLabel}>
                    {t(isBoarding ? "courses.preparingCourse" : "courses.startCourse")}
                  </span>
                </button>
                <Link className={styles.btnQuietInline} href={previewHref(template.id, 1)}>
                  {t("courses.preview")}
                </Link>
              </>
            )
          )}
          {/* Khóa tự tạo không có cuống vé chọn tuần, nên lối vào lộ trình nằm cạnh nút học. */}
          {roadmap && !template && (nextStep || roadmap.status === "paused") && (
            <Link className={styles.btnQuietInline} href={`/roadmaps/${roadmap.id}`}>
              {t("courses.viewRoadmap")}
            </Link>
          )}
        </div>

        {showError && actions.problem && (
          <div className={styles.inlineAlert}>
            <ProblemMessage problem={actions.problem} />
          </div>
        )}
      </div>

      {template && (
        <div className={styles.ticketStub}>
          <WeekPicker template={template} roadmap={roadmap} week={week} onWeek={onWeek} />
          {roadmap && (
            <Link className={styles.btnQuiet} href={`/roadmaps/${roadmap.id}`}>
              {t("courses.viewRoadmap")}
            </Link>
          )}
        </div>
      )}
    </article>
  );
}
