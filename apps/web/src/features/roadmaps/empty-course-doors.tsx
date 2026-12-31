"use client";

import Link from "next/link";
import { useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { firstLessonNumber, previewHref, type CourseCategory } from "./course-data";
import styles from "./courses-empty.module.css";
import type { RoadmapTemplate } from "./roadmap-data";
import type { useCourseActions } from "./use-course-actions";

const DOORS: { category: CourseCategory; labelKey: "courses.programming" | "courses.languages"; descKey: "courses.programmingDesc" | "courses.languagesDesc" }[] = [
  { category: "programming", labelKey: "courses.programming", descKey: "courses.programmingDesc" },
  { category: "languages", labelKey: "courses.languages", descKey: "courses.languagesDesc" },
];

/** Trạng thái chưa có khóa: hỏi thẳng người học muốn theo hướng nào và mở xem trước lộ trình đầu tiên. */
export function EmptyCourseDoors({
  templates,
  actions,
}: {
  templates: RoadmapTemplate[];
  actions: ReturnType<typeof useCourseActions>;
}) {
  const { t } = usePreferences();
  const [choice, setChoice] = useState<CourseCategory | null>(null);
  const picked = choice ? templates.find((item) => item.category === choice) : undefined;

  return (
    <div className={styles.emptyDoorsPanel}>
      <div className={styles.emptyDoorsHead}>
        <h2>{t("courses.emptyQuestion")}</h2>
        <p>{t("courses.emptyHint")}</p>
      </div>
      <div className={styles.doorsGrid} role="group" aria-label={t("courses.pickPath")}>
        {DOORS.map(({ category, labelKey, descKey }) => {
          const starter = templates.find((item) => item.category === category);
          const subtitle = starter
            ? `${starter.title}, ${t("templates.size", { weeks: starter.weekCount, items: starter.itemCount })}`
            : t(descKey);
          return (
            <button
              key={category}
              type="button"
              className={styles.doorCard}
              data-door={category}
              aria-pressed={choice === category}
              onClick={() => setChoice(choice === category ? null : category)}
            >
              <span className={styles.doorCardText}>
                <strong>{t(labelKey)}</strong>
                <span>{subtitle}</span>
              </span>
            </button>
          );
        })}
      </div>

      {choice && !picked && <p className={styles.starterDesc}>{t("courses.noStarterCourse")}</p>}

      {picked && (
        <div className={styles.starterPreview}>
          <div>
            <h3>{picked.title}</h3>
            <p className={styles.starterDesc}>{picked.description}</p>
            <p className={styles.starterMeta}>
              {t("templates.size", { weeks: picked.weekCount, items: picked.itemCount })}
            </p>
            <ol className={styles.starterRoute}>
              {picked.weeks.slice(0, 4).map((week, weekIdx) => (
                <li key={`${weekIdx}-${week.name}`}>
                  <details>
                    <summary>{t("courses.next", { position: weekIdx + 1, name: week.name })}</summary>
                    <ul>
                      {week.items.map((lesson, itemIdx) => (
                        <li key={lesson.title}>
                          <Link href={previewHref(picked.id, firstLessonNumber(picked, weekIdx) + itemIdx)}>
                            {lesson.title}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </details>
                </li>
              ))}
            </ol>
          </div>
          <div className={styles.starterActions}>
            <button
              type="button"
              className="button"
              aria-busy={actions.boarding}
              aria-disabled={actions.busy}
              onClick={() => void actions.board(picked.id)}
            >
              {t("courses.startCourse")}
            </button>
            <Link className="quiet" href={previewHref(picked.id, 1)}>
              {t("courses.preview")}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
