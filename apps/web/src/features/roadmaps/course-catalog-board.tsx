"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { firstLessonNumber, previewHref, type CourseCategory } from "./course-data";
import styles from "./courses-board.module.css";
import { CreateRoadmap } from "./create-roadmap";
import { ProblemMessage } from "./problem-message";
import type { RoadmapSummary, RoadmapTemplate } from "./roadmap-data";
import { plainText } from "./search-text";
import type { useCourseActions } from "./use-course-actions";

const MANY_COURSES = 3;
const FILTER_THRESHOLD = 6;
const CATEGORIES: Array<"all" | CourseCategory> = ["all", "programming", "languages"];

/** Bảng lật chữ cho các khóa chưa bắt đầu. Khóa đang học không lặp lại ở đây. */
export function CourseCatalogBoard({
  templates,
  roadmaps,
  loading,
  actions,
  onBoardStart,
}: {
  templates: RoadmapTemplate[] | undefined;
  roadmaps: RoadmapSummary[] | undefined;
  loading: boolean;
  actions: ReturnType<typeof useCourseActions>;
  onBoardStart?: (templateId: string) => void;
}) {
  const { t } = usePreferences();
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<"all" | CourseCategory>("all");
  const [openId, setOpenId] = useState<string | null>(null);

  const hasEnrolled = (roadmaps?.length ?? 0) > 0;
  const enrolledTemplateIds = new Set(
    (roadmaps ?? []).map((item) => item.templateId).filter((id): id is string => Boolean(id)),
  );
  const available = (templates ?? []).filter((tpl) => !enrolledTemplateIds.has(tpl.id));
  const studyingCount = (roadmaps ?? []).filter((item) => item.status === "studying").length;
  const showTools = !loading && available.length >= FILTER_THRESHOLD;

  const query = plainText(search);
  const found = available.filter((tpl) => {
    const catOk = !showTools || category === "all" || tpl.category === category;
    const textOk = !showTools || !query || plainText(`${tpl.title} ${tpl.description}`).includes(query);
    return catOk && textOk;
  });
  const isCategoryFiltered = showTools && category !== "all";
  const isFiltering = showTools && (Boolean(query) || isCategoryFiltered);

  return (
    <section className={styles.catalog} aria-labelledby="catalog-heading">
      <div className={styles.catalogHead}>
        <div>
          <h2 id="catalog-heading">{t(hasEnrolled ? "courses.otherCatalog" : "courses.allCatalog")}</h2>
          <p>{t("courses.catalogHint")}</p>
        </div>
        {showTools && (
          <div className={styles.catalogTools}>
            <label className="visually-hidden" htmlFor="course-search">
              {t("templates.search")}
            </label>
            <input
              id="course-search"
              className={styles.searchInput}
              type="search"
              autoComplete="off"
              placeholder={t("templates.search")}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <div className={styles.filterGroup} role="group" aria-label={t("courses.filterSubject")}>
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={styles.filterBtn}
                  aria-pressed={category === cat}
                  onClick={() => setCategory(cat)}
                >
                  {t(cat === "all" ? "courses.any" : `courses.${cat}`)}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {isFiltering && (
        <p className={styles.filterCount} role="status">
          {t("templates.found", { count: found.length })}
        </p>
      )}

      <div className={styles.flapHousing}>
        {loading && (
          <ul className={styles.flapList} aria-hidden="true">
            {[0, 1, 2].map((index) => (
              <li key={index} className={`${styles.flapItem} ${styles.skelItem}`}>
                <span className={styles.skelBar} />
              </li>
            ))}
          </ul>
        )}

        {!loading && available.length === 0 && (
          <p className={styles.allEnrolled}>{t("courses.allEnrolled")}</p>
        )}

        {!loading && available.length > 0 && found.length > 0 && (
          <ul className={styles.flapList}>
            {found.map((tpl) => {
              const isOpen = openId === tpl.id;
              const scope = `board:${tpl.id}`;
              const isBoarding = actions.boarding && actions.activeTarget === scope;
              const showError = Boolean(actions.problem && actions.problemTarget === scope);
              return (
                <li key={tpl.id} className={styles.flapItem} data-open={isOpen}>
                  <button
                    type="button"
                    className={styles.flapRow}
                    aria-expanded={isOpen}
                    aria-controls={`panel-${tpl.id}`}
                    onClick={() => setOpenId(isOpen ? null : tpl.id)}
                  >
                    <span className={styles.flapNameWrap}>
                      <span className={styles.flapTile}>{tpl.title}</span>
                    </span>
                    <span className={styles.flapWeeksWrap}>
                      <span className={`${styles.flapTile} ${styles.weeksTile}`}>
                        {t("courses.weeksCount", { count: tpl.weekCount })}
                      </span>
                    </span>
                    <span className={styles.flapAudience}>{tpl.description}</span>
                    <span className={styles.flapChevron} aria-hidden="true">
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M4 6l4 4 4-4" />
                      </svg>
                    </span>
                  </button>

                  {isOpen && (
                    <div id={`panel-${tpl.id}`} className={styles.unfoldedTicket}>
                      <div>
                        <ol className={styles.routeList}>
                          {tpl.weeks.map((week, weekIdx) => (
                            <li key={`${weekIdx}-${week.name}`} className={styles.routeWeek}>
                              <details>
                                <summary>{t("courses.next", { position: weekIdx + 1, name: week.name })}</summary>
                                <ul className={styles.routeLessons}>
                                  {week.items.map((lesson, itemIdx) => (
                                    <li key={`${itemIdx}-${lesson.title}`}>
                                      <Link href={previewHref(tpl.id, firstLessonNumber(tpl, weekIdx) + itemIdx)}>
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

                      <div className={styles.unfoldedCta}>
                        <p className={styles.unfoldedMeta}>
                          {t("templates.size", { weeks: tpl.weekCount, items: tpl.itemCount })}
                        </p>
                        {studyingCount >= MANY_COURSES && (
                          <p className={styles.nudge}>{t("courses.many", { count: studyingCount })}</p>
                        )}
                        <button
                          type="button"
                          className={`${styles.startBtn} ${styles.stableBtn}`}
                          aria-busy={isBoarding}
                          aria-disabled={actions.busy}
                          onClick={() => {
                            onBoardStart?.(tpl.id);
                            void actions.board(tpl.id, scope);
                          }}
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
                        {showError && actions.problem && (
                          <div className={styles.inlineAlert}>
                            <ProblemMessage problem={actions.problem} />
                          </div>
                        )}
                        <Link className={styles.previewLink} href={previewHref(tpl.id, 1)}>
                          {t("courses.preview")}
                        </Link>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {!loading && available.length > 0 && found.length === 0 && (
          <div>
            <div className={styles.flapEmpty}>
              <p>{t(isCategoryFiltered ? "courses.noMatch" : "templates.notFound")}</p>
              {isCategoryFiltered && (
                <button
                  type="button"
                  className={styles.resetBtn}
                  onClick={() => {
                    setCategory("all");
                    setSearch("");
                  }}
                >
                  {t("courses.clearFilter")}
                </button>
              )}
            </div>
            {!isCategoryFiltered && (
              <div className={styles.noMatchCreate}>
                <CreateRoadmap
                  key={search}
                  initialTitle={search.trim()}
                  submitLabel={t("roadmaps.create")}
                  onCreated={(id) => router.push(`/roadmaps/${id}`)}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
