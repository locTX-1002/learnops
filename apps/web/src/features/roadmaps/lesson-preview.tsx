"use client";

import Link from "next/link";
import { useApiData } from "@/features/api/use-api-data";
import { LessonResource, LessonText } from "@/features/items/lesson-text";
import { LessonScene } from "@/features/journey/lesson-scene";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { ProblemMessage } from "./problem-message";
import { previewHref } from "./course-data";
import { useCourseActions } from "./use-course-actions";
import { useWeekTitle } from "./use-week-title";

interface PreviewLesson {
  templateId: string;
  templateTitle: string;
  number: number;
  itemCount: number;
  weekPosition: number;
  weekName: string;
  title: string;
  descriptionMd: string | null;
  resourceUrl: string | null;
}

/** Đọc thử một bài trước khi lên tàu. Chưa có lộ trình nên không có ô tích, ghi chú hay nộp bài (FR-18). */
export function LessonPreview({ templateId, number }: { templateId: string; number: string }) {
  const { t } = usePreferences();
  const weekTitle = useWeekTitle();
  const actions = useCourseActions();
  const { data: lesson, problem, load } = useApiData<PreviewLesson>(
    `roadmap-templates/${encodeURIComponent(templateId)}/items/${encodeURIComponent(number)}`,
  );

  if (!lesson) {
    return problem ? (
      <>
        <ProblemMessage problem={problem} onReload={problem.code === "not_found" ? undefined : load} />
        <Link href="/roadmaps">{t("roadmap.backToList")}</Link>
      </>
    ) : (
      <div className="roadmap-loading" role="status">
        <span className="visually-hidden">{t("item.loading")}</span>
      </div>
    );
  }

  return (
    <LessonScene>
      <article className="item-page">
        <title>{`${lesson.title}, LearnOps`}</title>
        <p className="lesson-place">
          <Link href="/roadmaps">{t("roadmap.backToList")}</Link>
          <span>{t("courses.previewPlace", { number: lesson.number, count: lesson.itemCount })}</span>
        </p>
        <div className="roadmap-title">
          <h1>{lesson.title}</h1>
        </div>
        <p className="note">
          {lesson.templateTitle}. {weekTitle({ position: lesson.weekPosition, name: lesson.weekName })}
        </p>
        <div className="preview-notice">
          <p>{t("courses.previewNotice")}</p>
          <button
            type="button"
            className="button"
            aria-busy={actions.boarding}
            aria-disabled={actions.busy}
            onClick={() => void actions.board(lesson.templateId)}
          >
            {t("courses.startCourse")}
          </button>
        </div>
        {actions.problem && <ProblemMessage problem={actions.problem} />}
        {lesson.descriptionMd && (
          <section aria-labelledby="description-title">
            <h2 id="description-title" className="visually-hidden">{t("item.description")}</h2>
            <LessonText descriptionMd={lesson.descriptionMd} />
          </section>
        )}
        {lesson.resourceUrl && (
          <section aria-labelledby="link-title">
            <h2 id="link-title">{t("item.link")}</h2>
            <LessonResource url={lesson.resourceUrl} />
          </section>
        )}
        <nav className="preview-steps" aria-label={t("courses.previewSteps")}>
          {lesson.number > 1 && (
            <Link href={previewHref(lesson.templateId, lesson.number - 1)}>{t("courses.previousLesson")}</Link>
          )}
          {lesson.number < lesson.itemCount && (
            <Link href={previewHref(lesson.templateId, lesson.number + 1)}>{t("courses.nextLesson")}</Link>
          )}
        </nav>
      </article>
    </LessonScene>
  );
}
