"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { useApiData } from "@/features/api/use-api-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { ReviewDueResponse } from "@/features/review/review-data";
import { studyHref } from "@/features/roadmaps/course-data";
import type { RoadmapSummary } from "@/features/roadmaps/roadmap-data";
import { emitReviewDueCount } from "@/features/shell/review-due-event";
import { SceneHead } from "@/features/shell/scene-head";
import { detectBrowserTimeZone } from "@/features/study-day/browser-time-zone";
import { PRACTICES, practicesFor, sampleOf, SUBJECT_LANG, subjectOf, type PracticeEntry, type Subject } from "./practice-data";
import { practiceHint, practiceName, practiceText } from "./practice-texts";
import styles from "./practice.module.css";

const STATUS_ORDER: Record<RoadmapSummary["status"], number> = { studying: 0, done: 1, paused: 2 };

const dueUrl = (roadmapId?: string) =>
  `review/due?limit=1&tz=${encodeURIComponent(detectBrowserTimeZone())}${roadmapId ? `&roadmapId=${roadmapId}` : ""}`;

/** Số thẻ ôn được ngay: thẻ đến hạn cộng thẻ mới trong mức của hôm nay (BR-65). */
function readyCount(due: ReviewDueResponse | null, roadmapId: string): number {
  const deck = due?.decks?.find((each) => each.roadmapId === roadmapId);
  return deck ? deck.dueCount + Math.min(deck.newCount, due!.newRemainingToday) : 0;
}

/** Mỗi khóa là một bộ ôn riêng: thẻ của khóa và trò chơi của đúng khóa đó. */
export function PracticePage() {
  const { locale } = usePreferences();
  const params = useSearchParams();
  const { data: list, problem: listProblem } = useApiData<{ items: RoadmapSummary[] }>("roadmaps");
  const { data: due, problem: dueProblem } = useApiData<ReviewDueResponse>(dueUrl());

  useEffect(() => {
    if (due) emitReviewDueCount(due.dueCount);
  }, [due]);

  const courses = (list?.items ?? []).toSorted((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status]);
  const course = courses.find(({ id }) => id === params.get("course")) ?? courses[0];
  const isReady = (list !== null || listProblem !== null) && (due !== null || dueProblem !== null);
  const own = course ? practicesFor(course.templateId) : PRACTICES;
  const others = PRACTICES.filter((entry) => !own.includes(entry));
  const inDecks = due?.decks?.reduce((sum, deck) => sum + deck.dueCount, 0) ?? 0;
  const hasMixedCards = due !== null && due.dueCount > 0 && (courses.length !== 1 || due.dueCount > inDecks);

  // Đổi khóa chỉ đổi phần hiện ra, nên thay địa chỉ tại chỗ; ôn xong quay lại vẫn đúng khóa.
  const pick = (id: string) => window.history.replaceState(null, "", `/practice?course=${id}`);

  return (
    <div className={styles.page}>
      <SceneHead scene="practice" low>
        <h1>{practiceText(locale, "heading")}</h1>
        <p>{practiceText(locale, "intro")}</p>
      </SceneHead>

      {!isReady ? (
        <div className={styles.loading} role="status">
          <span className="visually-hidden">{practiceText(locale, "loading")}</span>
        </div>
      ) : (
        <>
          {courses.length > 1 && (
            <div className={styles.courses} role="group" aria-label={practiceText(locale, "pickCourse")}>
              {courses.map((each) => {
                const count = readyCount(due, each.id);
                return (
                  <button
                    key={each.id}
                    type="button"
                    data-course={each.templateId ?? "own"}
                    aria-pressed={each === course}
                    onClick={() => pick(each.id)}
                  >
                    {each.title}
                    {count > 0 && (
                      <b>
                        {count}
                        <span className="visually-hidden"> {practiceText(locale, "cards")}</span>
                      </b>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className={styles.set} key={course?.id ?? "none"}>
            <div>
              {course ? (
                <CourseDeck course={course} ready={due ? readyCount(due, course.id) : null} />
              ) : (
                <section className={styles.deck} data-course="own" aria-labelledby="deck-title">
                  <div className={styles.face}>
                    <h2 id="deck-title">{practiceText(locale, listProblem ? "listProblem" : "noCourse")}</h2>
                    <p className={styles.note}>{practiceText(locale, listProblem ? "listProblemHint" : "noCourseHint")}</p>
                    <Link href={listProblem ? "/review" : "/roadmaps"} className={styles.start}>
                      {practiceText(locale, listProblem ? "openCards" : "seeCourses")}
                    </Link>
                  </div>
                </section>
              )}
              {hasMixedCards && (
                <p className={styles.mixed}>
                  <Link href="/review">{practiceText(locale, "mixed", due.dueCount)}</Link>
                </p>
              )}
            </div>
            <section className={styles.games} aria-labelledby="games-title">
              <h2 id="games-title">{practiceText(locale, course ? "gamesOfCourse" : "games")}</h2>
              <PracticeList entries={own} subject={subjectOf(course?.templateId)} />
            </section>
          </div>

          {others.length > 0 && (
            <details className={styles.others}>
              <summary>{practiceText(locale, "otherGames", others.length)}</summary>
              <PracticeList entries={others} subject={null} wide />
            </details>
          )}
        </>
      )}
    </div>
  );
}

/** Chồng thẻ của khóa. Mặt trên là câu hỏi thật sắp ôn, bấm vào là bắt đầu. */
function CourseDeck({ course, ready }: { course: RoadmapSummary; ready: number | null }) {
  const { locale } = usePreferences();
  const { data } = useApiData<ReviewDueResponse>(dueUrl(course.id));
  const question = ready ? data?.cards[0]?.prompt.replace(/`|\*\*/g, "") : undefined;
  const hasCards = ready === null || ready > 0;

  return (
    <section className={styles.deck} data-course={course.templateId ?? "own"} data-empty={!hasCards || undefined} aria-labelledby="deck-title">
      <div className={styles.face}>
        <h2 id="deck-title">{course.title}</h2>
        {question ? (
          <p className={styles.question}>
            {question}
          </p>
        ) : (
          <p className={styles.note}>{practiceText(locale, hasCards ? "deckHint" : "deckDone")}</p>
        )}
        <div className={styles.foot}>
          {ready !== null && ready > 0 && <p>{practiceText(locale, "ready", ready)}</p>}
          <Link href={hasCards ? `/review?roadmapId=${course.id}` : studyHref(course)} className={styles.start}>
            {practiceText(locale, hasCards ? "start" : course.nextStep ? "learnOn" : "openCourse")}
          </Link>
        </div>
      </div>
    </section>
  );
}

function PracticeList({ entries, subject, wide }: { entries: readonly PracticeEntry[]; subject: Subject | null; wide?: boolean }) {
  const { locale } = usePreferences();
  return (
    <ul className={styles.list} data-wide={wide}>
      {entries.map((entry) => {
        const sample = sampleOf(entry, subject);
        return (
          <li key={entry.id}>
            <Link href={entry.href}>
              <span className={styles.sample} data-subject={sample.subject} lang={SUBJECT_LANG[sample.subject]} aria-hidden="true">
                {sample.text}
              </span>
              <span className={styles.copy}>
                <strong>{practiceName(locale, entry.id)}</strong>
                <span>{practiceHint(locale, entry.id)}</span>
              </span>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M9 5l7 7-7 7" />
              </svg>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
