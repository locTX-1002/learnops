"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useApiData } from "@/features/api/use-api-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { PracticeStrip } from "@/features/shell/practice-strip";
import { useUndo } from "@/features/undo/undo-provider";
import { CreateRoadmap } from "./create-roadmap";
import { MyCourses } from "./my-courses";
import { ProblemMessage } from "./problem-message";
import type { RoadmapSummary, RoadmapTemplate } from "./roadmap-data";
import { Station } from "./station";
import { useCourseActions } from "./use-course-actions";

/** Mọi khóa ở một nơi: sân ga, khóa của bạn, công cụ AI & thực hành, bảng giờ, tự tạo (FR-18). */
export function CoursesPage() {
  const { t } = usePreferences();
  const router = useRouter();
  const { undoneCount } = useUndo();
  const mine = useApiData<{ items: RoadmapSummary[] }>("roadmaps", undoneCount);
  const all = useApiData<{ items: RoadmapTemplate[] }>("roadmap-templates");
  const actions = useCourseActions(() => void mine.load());
  const roadmaps = mine.data?.items;
  const templates = all.data?.items;
  const loadProblem = mine.problem ?? all.problem;

  const mineList = roadmaps && roadmaps.length > 0 && <MyCourses roadmaps={roadmaps} actions={actions} />;

  return (
    <div className="courses">
      <title>{t("roadmaps.pageTitle")}</title>
      <div className="dashboard-head">
        <h1>{t("roadmaps.heading")}</h1>
        {roadmaps && (
          <a className="quiet" href="#new-roadmap-title">
            {t("roadmaps.newTitle")}
          </a>
        )}
      </div>
      {actions.problem && <ProblemMessage problem={actions.problem} />}
      {loadProblem && (
        <ProblemMessage
          problem={loadProblem}
          onReload={() => {
            void mine.load();
            void all.load();
          }}
        />
      )}
      {!loadProblem && !(roadmaps && templates) && (
        <div className="roadmap-loading" role="status">
          <span className="visually-hidden">{t("roadmap.loading")}</span>
        </div>
      )}
      {roadmaps && templates && (
        <Station templates={templates} roadmaps={roadmaps} actions={actions}>
          {mineList}
        </Station>
      )}
      {!templates && mineList}
      <PracticeStrip />
      {roadmaps && (
        <section className="own-roadmap" aria-labelledby="new-roadmap-title">
          <h2 id="new-roadmap-title">{t("roadmaps.newTitle")}</h2>
          <CreateRoadmap submitLabel={t("roadmaps.create")} onCreated={(id) => router.push(`/roadmaps/${id}`)} />
          <p>
            <Link className="text-link" href="/roadmaps/import-pdf">
              {t("pdfImport.cta")}
            </Link>
          </p>
        </section>
      )}
    </div>
  );
}
