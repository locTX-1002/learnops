"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { useApiData } from "@/features/api/use-api-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { RoadmapSummary } from "@/features/roadmaps/roadmap-data";
import { SceneHead } from "@/features/shell/scene-head";
import { emitReviewDueCount } from "@/features/shell/review-due-event";
import { detectBrowserTimeZone } from "@/features/study-day/browser-time-zone";
import {
  REVIEW_TURN_LIMIT,
  cardKey,
  enqueueLocalRetry,
  isReviewSourceType,
  type ReviewCard,
  type ReviewDueResponse,
  type ReviewGradeResponse,
  type ReviewRating,
  type ReviewSourceType,
  type SessionCard,
} from "./review-data";
import { ReviewFlashcard } from "./review-flashcard";
import styles from "./review.module.css";
import { reviewText, type ReviewTextKey } from "./review-texts";

const SOURCE_LABELS: Record<ReviewSourceType, ReviewTextKey> = {
  error_log: "sourceErrorLog",
  ai_question: "sourceAiQuestion",
  play_mistake: "sourcePlayMistake",
  lesson_check: "sourceLessonCheck",
};

const STATE_LABELS: Record<ReviewCard["state"], ReviewTextKey> = {
  new: "stateNew",
  learning: "stateLearning",
  review: "stateReview",
  relearning: "stateRelearning",
};

interface ReviewStats {
  dueCount: number;
  newCount: number;
  newRemainingToday: number;
  incompleteErrorLogCount: number;
  reviewedTodayCount: number;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "BUTTON" || tag === "A" || Boolean(target.closest("button, a"));
}

export function ReviewPage() {
  const { locale } = usePreferences();
  const router = useRouter();
  const searchParams = useSearchParams();
  const localeRef = useRef(locale);
  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  const rawSourceType = searchParams.get("sourceType");
  const activeSourceType = isReviewSourceType(rawSourceType) ? rawSourceType : null;
  const activeNoteId = searchParams.get("noteId")?.trim() || null;
  const activeRoadmapId = searchParams.get("roadmapId")?.trim() || null;
  const practiceHref = activeRoadmapId ? `/practice?course=${encodeURIComponent(activeRoadmapId)}` : "/practice";

  const [reloadNonce, setReloadNonce] = useState(0);
  const filterKey = `${activeSourceType ?? ""}|${activeNoteId ?? ""}|${activeRoadmapId ?? ""}|${reloadNonce}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<"network" | "invalid" | null>(null);
  const [stats, setStats] = useState<ReviewStats | null>(null);
  const [queue, setQueue] = useState<SessionCard[]>([]);
  const [initialCardCount, setInitialCardCount] = useState(0);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [streak, setStreak] = useState(0);
  const [submittingKey, setSubmittingKey] = useState<string | null>(null);
  const [turnComplete, setTurnComplete] = useState(false);
  const [gradedInTurn, setGradedInTurn] = useState(0);
  const [retriedInTurn, setRetriedInTurn] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [gradeError, setGradeError] = useState<string | null>(null);

  const loading = loadedKey !== filterKey;
  const submitting = submittingKey === filterKey;

  useEffect(() => {
    if (stats) emitReviewDueCount(stats.dueCount);
  }, [stats]);

  const generationRef = useRef(0);
  const submittingRef = useRef(false);
  const cardTitleRef = useRef<HTMLHeadingElement>(null);
  const answerRef = useRef<HTMLDivElement>(null);
  const summaryTitleRef = useRef<HTMLHeadingElement>(null);
  const gradeErrorRef = useRef<HTMLParagraphElement>(null);
  const shouldFocusCardRef = useRef(false);
  const shouldFocusAnswerRef = useRef(false);
  const shouldFocusSummaryRef = useRef(false);

  const showAllCards = useCallback(() => {
    generationRef.current += 1;
    setNotice(null);
    setGradeError(null);
    router.replace("/review");
  }, [router]);

  useEffect(() => {
    const controller = new AbortController();
    const requestGen = generationRef.current;
    const params = new URLSearchParams({ limit: String(REVIEW_TURN_LIMIT), tz: detectBrowserTimeZone() });
    if (activeSourceType) params.set("sourceType", activeSourceType);
    if (activeNoteId) params.set("noteId", activeNoteId);
    if (activeRoadmapId) params.set("roadmapId", activeRoadmapId);

    void callApi<ReviewDueResponse>("GET", `review/due?${params.toString()}`, localeRef.current, undefined, {
      signal: controller.signal,
    }).then((res) => {
      if (controller.signal.aborted || requestGen !== generationRef.current) return;
      setLoadedKey(filterKey);
      if (!res.ok) {
        setLoadError(res.problem.status === 400 ? "invalid" : "network");
        return;
      }
      setLoadError(null);
      setStats({
        dueCount: res.data.dueCount,
        newCount: res.data.newCount,
        newRemainingToday: res.data.newRemainingToday,
        incompleteErrorLogCount: res.data.incompleteErrorLogCount,
        reviewedTodayCount: res.data.reviewedTodayCount,
      });
      setQueue(res.data.cards.map((card) => ({ card, localRetry: false })));
      setInitialCardCount(res.data.cards.length);
      setIndex(0);
      setRevealed(false);
      setTurnComplete(false);
      setGradedInTurn(0);
      setStreak(0);
      setRetriedInTurn(0);
      setGradeError(null);
    });

    return () => {
      generationRef.current += 1;
      submittingRef.current = false;
      controller.abort();
    };
  }, [activeSourceType, activeNoteId, activeRoadmapId, reloadNonce, filterKey]);

  const current = queue[index] ?? null;

  useEffect(() => {
    if (shouldFocusAnswerRef.current && revealed) {
      shouldFocusAnswerRef.current = false;
      answerRef.current?.focus();
    }
  }, [revealed]);

  useEffect(() => {
    if (shouldFocusCardRef.current && current && !turnComplete) {
      shouldFocusCardRef.current = false;
      cardTitleRef.current?.focus();
    }
  }, [current, index, turnComplete]);

  useEffect(() => {
    if (shouldFocusSummaryRef.current && turnComplete) {
      shouldFocusSummaryRef.current = false;
      summaryTitleRef.current?.focus();
    }
  }, [turnComplete]);

  // Trên điện thoại câu báo nằm ngay dưới hàng nút, dễ khuất sau thanh điều hướng.
  useEffect(() => {
    if (gradeError) gradeErrorRef.current?.scrollIntoView({ block: "nearest" });
  }, [gradeError]);

  const requestReload = useCallback((preserveNotice: boolean) => {
    generationRef.current += 1;
    if (!preserveNotice) setNotice(null);
    setGradeError(null);
    setLoadError(null);
    setReloadNonce((n) => n + 1);
  }, []);

  const revealCard = useCallback(() => {
    if (!current || revealed || submitting || turnComplete) return;
    shouldFocusAnswerRef.current = true;
    setRevealed(true);
  }, [current, revealed, submitting, turnComplete]);

  const finishRetryCard = useCallback(() => {
    if (!current || !current.localRetry || !revealed) return;
    const nextIndex = index + 1;
    setRetriedInTurn((count) => count + 1);
    setRevealed(false);
    setGradeError(null);
    if (nextIndex >= queue.length) {
      shouldFocusSummaryRef.current = true;
      setTurnComplete(true);
    } else {
      shouldFocusCardRef.current = true;
      setIndex(nextIndex);
    }
  }, [current, revealed, index, queue.length]);

  /** Vẫn chưa nhớ thì câu này quay lại ở cuối lượt, lịch ôn không đổi. */
  const repeatRetryCard = useCallback(() => {
    if (!current || !current.localRetry || !revealed) return;
    shouldFocusCardRef.current = true;
    setQueue([...queue, current]);
    setRevealed(false);
    setIndex(index + 1);
  }, [current, revealed, queue, index]);

  const submitGrade = useCallback(
    async (rating: ReviewRating) => {
      if (!current || current.localRetry || !revealed || submitting || submittingRef.current || turnComplete || loading) return;
      submittingRef.current = true;
      const requestGen = generationRef.current;
      const requestFilterKey = filterKey;
      setSubmittingKey(requestFilterKey);
      setGradeError(null);
      setNotice(null);

      let res: Awaited<ReturnType<typeof callApi<ReviewGradeResponse>>>;
      try {
        res = await callApi<ReviewGradeResponse>("POST", `review/grade?tz=${encodeURIComponent(detectBrowserTimeZone())}`, localeRef.current, {
          sourceType: current.card.sourceType,
          sourceId: current.card.sourceId,
          sourceKey: current.card.sourceKey,
          rating,
          version: current.card.version,
        });
      } finally {
        if (requestGen === generationRef.current) submittingRef.current = false;
      }

      if (requestGen !== generationRef.current) return;
      setSubmittingKey((cur) => (cur === requestFilterKey ? null : cur));

      if (!res.ok) {
        if (res.problem.code === "version_conflict") {
          setNotice(reviewText(localeRef.current, "conflictNotice"));
          requestReload(true);
          return;
        }
        if (res.problem.code === "not_found") {
          setNotice(reviewText(localeRef.current, "notFoundNotice"));
          requestReload(true);
          return;
        }
        setGradeError(reviewText(localeRef.current, "gradeFailed"));
        return;
      }

      setStats({
        dueCount: res.data.dueCount,
        newCount: res.data.newCount,
        newRemainingToday: res.data.newRemainingToday,
        incompleteErrorLogCount: res.data.incompleteErrorLogCount,
        reviewedTodayCount: res.data.reviewedTodayCount,
      });

      const nextQueue = rating === 1 ? enqueueLocalRetry(queue, index, current.card) : queue;
      const nextIndex = index + 1;

      setStreak((count) => (rating === 1 ? 0 : count + 1));
      setGradedInTurn((count) => count + 1);
      setQueue(nextQueue);
      setRevealed(false);

      if (nextIndex >= nextQueue.length) {
        shouldFocusSummaryRef.current = true;
        setTurnComplete(true);
      } else {
        shouldFocusCardRef.current = true;
        setIndex(nextIndex);
      }
    },
    [current, revealed, submitting, turnComplete, loading, filterKey, queue, index, requestReload],
  );

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (loading || loadError || turnComplete || !current || submitting) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.querySelector("dialog[open]")) return;
      if (isTypingTarget(event.target)) return;

      if (!revealed && (event.code === "Space" || event.key === " ")) {
        if (isInteractiveTarget(event.target)) return;
        event.preventDefault();
        revealCard();
        return;
      }

      if (revealed && !current.localRetry && ["1", "2", "3", "4"].includes(event.key)) {
        event.preventDefault();
        void submitGrade(Number(event.key) as ReviewRating);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [loading, loadError, turnComplete, current, submitting, revealed, revealCard, submitGrade]);

  const newToday = stats ? Math.min(stats.newCount, stats.newRemainingToday) : 0;
  const hasFilters = activeSourceType !== null || activeNoteId !== null || activeRoadmapId !== null;
  const hasMoreToReview = hasFilters
    ? initialCardCount === REVIEW_TURN_LIMIT
    : stats !== null && (stats.dueCount > 0 || (stats.newCount > 0 && stats.newRemainingToday > 0));
  const hitDailyNewCap =
    stats !== null && stats.dueCount === 0 && stats.newCount > 0 && stats.newRemainingToday === 0;

  return (
    <div className={styles.page}>
      <title>{`${reviewText(locale, "pageTitle")}, LearnOps`}</title>
      <SceneHead scene="review" low>
        <h1>{reviewText(locale, "pageTitle")}</h1>
        <p>{reviewText(locale, "pageIntro")}</p>
      </SceneHead>

      <div className={styles.topRow}>
        {current && !loading && !loadError && !turnComplete ? (
          <ol className={styles.stops} aria-hidden="true">
            {queue.map((_, position) => (
              <li key={position} data-state={position < index ? "done" : position === index ? "now" : undefined} />
            ))}
          </ol>
        ) : (
          <span />
        )}
        {streak > 1 && (
          <p key={streak} className={styles.streak}>
            {reviewText(locale, "streak", { count: streak })}
          </p>
        )}
      </div>

      {hasFilters && (
        <div className={styles.noteFilterBar}>
          <span>
            {activeNoteId ? (
              reviewText(locale, "noteFilterNote")
            ) : activeSourceType ? (
              reviewText(locale, "sourceFilterNote", { source: reviewText(locale, SOURCE_LABELS[activeSourceType]) })
            ) : (
              <CourseName id={activeRoadmapId!} />
            )}
          </span>
          <button type="button" className="text-link" disabled={submitting} onClick={showAllCards}>
            {reviewText(locale, "clearFilters")}
          </button>
        </div>
      )}

      {notice && (
        <p role="status" className={styles.notice}>
          {notice}
        </p>
      )}

      {loading ? (
        <section className={styles.stateCard} role="status">
          <p className={styles.stateBody}>{reviewText(locale, "loading")}</p>
        </section>
      ) : loadError ? (
        <section className={styles.stateCard} role="alert">
          <p className={styles.stateBody}>
            {reviewText(locale, loadError === "invalid" ? "invalidFilter" : "loadFailed")}
          </p>
          <div className={styles.actions}>
            {loadError === "invalid" && (
              <button
                type="button"
                className={`button ${styles.actionBtn}`}
                onClick={showAllCards}
              >
                {reviewText(locale, "clearFilters")}
              </button>
            )}
            <button
              type="button"
              className={loadError === "invalid" ? styles.secondaryBtn : `button ${styles.actionBtn}`}
              onClick={() => requestReload(false)}
            >
              {reviewText(locale, "retry")}
            </button>
          </div>
        </section>
      ) : turnComplete ? (
        <section className={`${styles.stateCard} ${styles.summaryCard}`} aria-labelledby="review-summary-title">
          <h2 id="review-summary-title" ref={summaryTitleRef} tabIndex={-1}>
            {reviewText(locale, "summaryTitle")}
          </h2>
          <p className={styles.stateBody}>{reviewText(locale, "summaryReviewed", { count: gradedInTurn })}</p>
          {retriedInTurn > 0 && (
            <p className={styles.stateBody}>{reviewText(locale, "summaryRetried", { count: retriedInTurn })}</p>
          )}
          <div className={styles.actions}>
            {hasMoreToReview && (
              <button type="button" className={`button ${styles.actionBtn}`} onClick={() => requestReload(false)}>
                {reviewText(locale, "nextTurn")}
              </button>
            )}
            <Link href={practiceHref} className={styles.secondaryBtn}>
              {reviewText(locale, "backPractice")}
            </Link>
          </div>
        </section>
      ) : !current ? (
        <section className={styles.stateCard} aria-labelledby="review-empty-title">
          <h2 id="review-empty-title">
            {hitDailyNewCap
              ? reviewText(locale, "emptyCapTitle")
              : hasFilters
                ? reviewText(locale, "emptyFilteredTitle")
                : reviewText(locale, "emptyTitle")}
          </h2>
          <p className={styles.stateBody}>
            {hitDailyNewCap
              ? reviewText(locale, "emptyCapBody", { count: stats?.newCount ?? 0 })
              : hasFilters
                ? reviewText(locale, "emptyFilteredBody")
                : reviewText(locale, "emptyBody")}
          </p>
          <div className={styles.actions}>
            {hasFilters ? (
              <button
                type="button"
                className={`button ${styles.actionBtn}`}
                onClick={showAllCards}
              >
                {reviewText(locale, "clearFilters")}
              </button>
            ) : (
              <>
                <Link href="/roadmaps" className={`button ${styles.actionBtn}`}>
                  {reviewText(locale, "openCourses")}
                </Link>
                <Link href="/error-logs" className={styles.secondaryBtn}>
                  {reviewText(locale, "openErrorLogs")}
                </Link>
              </>
            )}
            <button type="button" className={styles.secondaryBtn} onClick={() => requestReload(false)}>
              {reviewText(locale, "reloadQueue")}
            </button>
          </div>
        </section>
      ) : (
        <ReviewFlashcard
          key={`${cardKey(current.card)}:${current.localRetry ? "retry" : "main"}:${index}`}
          session={current}
          sourceLabel={reviewText(locale, SOURCE_LABELS[current.card.sourceType])}
          stateLabel={reviewText(locale, current.localRetry ? "localRetryBadge" : STATE_LABELS[current.card.state])}
          position={index + 1}
          total={queue.length}
          revealed={revealed}
          submitting={submitting}
          gradeError={gradeError}
          titleRef={cardTitleRef}
          answerRef={answerRef}
          gradeErrorRef={gradeErrorRef}
          onReveal={revealCard}
          onGrade={(rating) => void submitGrade(rating)}
          onRetryDone={finishRetryCard}
          onRetryAgain={repeatRetryCard}
        />
      )}

      {/* Đặt câu đếm hôm nay và dải nhắc lỗi thiếu dưới thẻ để điện thoại 360px thấy ngay thẻ đầu tiên mà vẫn đúng thứ tự Tab. */}
      {stats && (
        <p className={styles.today}>
          {reviewText(locale, "todayDone", { count: stats.reviewedTodayCount })}{" "}
          {stats.dueCount > 0
            ? reviewText(locale, "todayDue", { count: stats.dueCount })
            : newToday > 0 && reviewText(locale, "todayNew", { count: newToday })}
        </p>
      )}

      {stats && stats.incompleteErrorLogCount > 0 && (
        <aside className={styles.banner}>
          <span>{reviewText(locale, "incompletePrefix", { count: stats.incompleteErrorLogCount })}</span>
          <Link href="/error-logs" className={styles.bannerLink}>
            {reviewText(locale, "incompleteLink")}
          </Link>
        </aside>
      )}
    </div>
  );
}

/** Cho người học biết đang ôn bộ thẻ của khóa nào. */
function CourseName({ id }: { id: string }) {
  const { locale } = usePreferences();
  const { data } = useApiData<{ items: RoadmapSummary[] }>("roadmaps");
  const title = data?.items.find((roadmap) => roadmap.id === id)?.title;
  return title ? reviewText(locale, "courseFilterNote", { course: title }) : reviewText(locale, "courseFilterPlain");
}
