"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { AiStatus } from "@/features/ai/ai-data";
import { useApiData } from "@/features/api/use-api-data";
import { problemKey, problemParams } from "@/features/auth/auth-client";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { useUndo } from "@/features/undo/undo-provider";
import { CourseCatalogBoard } from "./course-catalog-board";
import emptyStyles from "./courses-empty.module.css";
import styles from "./courses-hero.module.css";
import { CreateRoadmap } from "./create-roadmap";
import { EmptyCourseDoors } from "./empty-course-doors";
import { OtherEnrolledCourses } from "./other-enrolled-courses";
import { PrimaryCourseTicket } from "./primary-course-ticket";
import { ProblemMessage } from "./problem-message";
import type { RoadmapSummary, RoadmapTemplate } from "./roadmap-data";
import { Station } from "./station";
import { useCourseActions } from "./use-course-actions";

/** Trang Khóa học: sân ga 3D liền mạch với tờ vé, hàng khóa đang học khác và bảng lật chữ. */
export function CoursesPage() {
  const { t, locale } = usePreferences();
  const router = useRouter();
  const { undoneCount } = useUndo();
  const mine = useApiData<{ items: RoadmapSummary[] }>("roadmaps", undoneCount);
  const all = useApiData<{ items: RoadmapTemplate[] }>("roadmap-templates");
  const actions = useCourseActions(() => void mine.load());
  const [primaryId, setPrimaryId] = useState<string | null>(null);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [calledId, setCalledId] = useState<string | null>(null);
  const [week, setWeek] = useState(-1);
  const [pdfImportEnabled, setPdfImportEnabled] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch("/bff/api/ai/status", {
          headers: { "accept-language": locale },
          signal: controller.signal,
        });
        if (!res.ok) return;
        const body = (await res.json().catch(() => null)) as Partial<AiStatus> | null;
        if (controller.signal.aborted || !body) return;
        if (body.configured === true && body.enabled === true && body.regionBlocked !== true) {
          setPdfImportEnabled(true);
        }
      } catch {
        // Thăm dò im lặng: không chặn trang nếu máy chủ chưa bật AI.
      }
    })();
    return () => controller.abort();
  }, [locale]);

  const roadmaps = mine.data?.items;
  const templates = all.data?.items;
  const loadProblem = mine.problem ?? all.problem;
  const isInitialLoading = !loadProblem && !(roadmaps && templates);
  const showFullError = Boolean(loadProblem && !roadmaps);

  const primary =
    roadmaps && roadmaps.length > 0
      ? (roadmaps.find((item) => item.id === primaryId) ??
        roadmaps.find((item) => item.status === "studying") ??
        roadmaps[0])
      : undefined;
  const otherRoadmaps = primary && roadmaps ? roadmaps.filter((item) => item.id !== primary.id) : [];
  const primaryTemplate = primary?.templateId
    ? templates?.find((tpl) => tpl.id === primary.templateId)
    : undefined;
  const studyingCount = (roadmaps ?? []).filter((item) => item.status === "studying").length;
  const showYard = Boolean(!showFullError && roadmaps && templates && roadmaps.length > 0 && templates.length > 0);

  function reloadAll() {
    void mine.load();
    void all.load();
  }

  return (
    <div className={styles.page}>
      <title>{t("roadmaps.pageTitle")}</title>

      {showYard && roadmaps && templates ? (
        <Station
          templates={templates}
          roadmaps={roadmaps}
          primary={primary}
          chosenId={chosenId}
          calledId={calledId}
          onChoose={(templateId) => setChosenId(templateId)}
          actions={actions}
        />
      ) : (
        <>
          <header className={styles.heroBand} data-scene="practice">
            <h1 className={styles.heroTitle}>{t("roadmaps.heading")}</h1>
          </header>

          <section className={styles.heroSlot} aria-label={t("courses.mine")}>
            {isInitialLoading && (
              <div className={emptyStyles.skeletonTicket} role="status" aria-busy="true">
                <span className="visually-hidden">{t("roadmap.loading")}</span>
                <span className={`${emptyStyles.skelBar} ${emptyStyles.skelTitle}`} aria-hidden="true" />
                <span className={`${emptyStyles.skelBar} ${emptyStyles.skelLine}`} aria-hidden="true" />
                <span className={`${emptyStyles.skelBar} ${emptyStyles.skelRail}`} aria-hidden="true" />
                <span className={`${emptyStyles.skelBar} ${emptyStyles.skelBtn}`} aria-hidden="true" />
              </div>
            )}

            {showFullError && loadProblem && (
              <div className={emptyStyles.errorPanel} role="alert">
                <h2>{t(problemKey(loadProblem), problemParams(loadProblem, locale, t("error.later")))}</h2>
                <button type="button" className="button" onClick={reloadAll}>
                  {t("dashboard.retry")}
                </button>
              </div>
            )}

            {!showFullError && roadmaps && templates && roadmaps.length === 0 && (
              <EmptyCourseDoors templates={templates} actions={actions} />
            )}

            {!showFullError && primary && (
              <PrimaryCourseTicket
                roadmap={primary}
                template={primaryTemplate}
                studyingCount={studyingCount}
                week={week}
                onWeek={setWeek}
                actions={actions}
              />
            )}
          </section>
        </>
      )}

      {loadProblem && !showFullError && (
        <div className={styles.notice}>
          <ProblemMessage problem={loadProblem} onReload={reloadAll} />
        </div>
      )}

      {otherRoadmaps.length > 0 && (
        <OtherEnrolledCourses
          roadmaps={otherRoadmaps}
          actions={actions}
          onSelectPrimary={(id) => {
            setPrimaryId(id);
            const picked = roadmaps?.find((item) => item.id === id);
            if (picked?.templateId) setChosenId(picked.templateId);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
        />
      )}

      {!showFullError && (
        <CourseCatalogBoard
          templates={templates}
          roadmaps={roadmaps}
          loading={!templates && !all.problem}
          actions={actions}
          onBoardStart={(templateId) => {
            setCalledId(templateId);
            setChosenId(templateId);
          }}
        />
      )}

      {roadmaps && (
        <section className={styles.ownRoadmap} aria-labelledby="new-roadmap-title">
          <h2 id="new-roadmap-title">{t("roadmaps.newTitle")}</h2>
          <CreateRoadmap submitLabel={t("roadmaps.create")} onCreated={(id) => router.push(`/roadmaps/${id}`)} />
          {pdfImportEnabled && (
            <Link className={styles.importLink} href="/roadmaps/import-pdf">
              {t("courses.importPdf")}
            </Link>
          )}
        </section>
      )}
    </div>
  );
}
