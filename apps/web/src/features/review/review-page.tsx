"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { callApi } from "@/features/api/api-client";
import { Markdown } from "@/features/markdown/markdown";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { SceneHead } from "@/features/shell/scene-head";
import { emitReviewDueCount } from "@/features/shell/review-due-event";
import { detectBrowserTimeZone } from "@/features/study-day/browser-time-zone";
import {
  REVIEW_SOURCE_TYPES,
  REVIEW_TURN_LIMIT,
  cardKey,
  enqueueLocalRetry,
  formatReviewInterval,
  isReviewSourceType,
  type ReviewCard,
  type ReviewDueResponse,
  type ReviewGradeResponse,
  type ReviewRating,
  type ReviewSourceType,
  type SessionCard,
} from "./review-data";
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

const RATING_CONFIG: readonly {
  rating: ReviewRating;
  label: ReviewTextKey;
  previewKey: "again" | "hard" | "good" | "easy";
  className: string;
}[] = [
  { rating: 1, label: "rateAgain", previewKey: "again", className: styles.rateAgain },
  { rating: 2, label: "rateHard", previewKey: "hard", className: styles.rateHard },
  { rating: 3, label: "rateGood", previewKey: "good", className: styles.rateGood },
  { rating: 4, label: "rateEasy", previewKey: "easy", className: styles.rateEasy },
];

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

  const [reloadNonce, setReloadNonce] = useState(0);
  const filterKey = `${activeSourceType ?? ""}|${activeNoteId ?? ""}|${reloadNonce}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<"network" | "invalid" | null>(null);
  const [stats, setStats] = useState<ReviewStats | null>(null);
  const [queue, setQueue] = useState<SessionCard[]>([]);
  const [initialCardCount, setInitialCardCount] = useState(0);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [draft, setDraft] = useState({ card: "", text: "" });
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

  const applyFilter = useCallback(
    (nextSourceType: ReviewSourceType | null, nextNoteId: string | null) => {
      const effectiveNoteId = nextSourceType !== null && nextSourceType !== "ai_question" ? null : nextNoteId;
      if (nextSourceType === activeSourceType && effectiveNoteId === activeNoteId) return;
      generationRef.current += 1;
      const params = new URLSearchParams();
      if (nextSourceType) params.set("sourceType", nextSourceType);
      if (effectiveNoteId) params.set("noteId", effectiveNoteId);
      const query = params.toString();
      setNotice(null);
      setGradeError(null);
      router.replace(query ? `/review?${query}` : "/review");
    },
    [router, activeSourceType, activeNoteId],
  );

  useEffect(() => {
    const controller = new AbortController();
    const requestGen = generationRef.current;
    const params = new URLSearchParams({ limit: String(REVIEW_TURN_LIMIT), tz: detectBrowserTimeZone() });
    if (activeSourceType) params.set("sourceType", activeSourceType);
    if (activeNoteId) params.set("noteId", activeNoteId);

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
      setRetriedInTurn(0);
      setGradeError(null);
    });

    return () => {
      generationRef.current += 1;
      submittingRef.current = false;
      controller.abort();
    };
  }, [activeSourceType, activeNoteId, reloadNonce, filterKey]);

  const current = queue[index] ?? null;
  // Câu trả lời chỉ để người học tự so, không gửi đi. Gắn với đúng lượt thẻ nên sang thẻ khác là ô trống.
  const draftKey = `${filterKey}|${index}`;
  const typed = draft.card === draftKey ? draft.text : "";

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

  const hasFilters = activeSourceType !== null || activeNoteId !== null;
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

      <div className={styles.filters} role="group" aria-label={reviewText(locale, "filterLabel")}>
        <button
          type="button"
          className={styles.chip}
          disabled={submitting}
          aria-pressed={activeSourceType === null}
          onClick={() => applyFilter(null, activeNoteId)}
        >
          {reviewText(locale, "filterAll")}
        </button>
        {REVIEW_SOURCE_TYPES.map((sourceType) => (
          <button
            key={sourceType}
            type="button"
            className={styles.chip}
            disabled={submitting}
            aria-pressed={activeSourceType === sourceType}
            onClick={() => applyFilter(sourceType, activeNoteId)}
          >
            {reviewText(locale, SOURCE_LABELS[sourceType])}
          </button>
        ))}
      </div>

      {activeNoteId && (
        <div className={styles.noteFilterBar}>
          <span>{reviewText(locale, "noteFilterNote")}</span>
          <button
            type="button"
            className={styles.secondaryBtn}
            disabled={submitting}
            onClick={() => applyFilter(activeSourceType, null)}
          >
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
                onClick={() => applyFilter(null, null)}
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
            <Link href="/dashboard" className={styles.secondaryBtn}>
              {reviewText(locale, "backDashboard")}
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
                onClick={() => applyFilter(null, null)}
              >
                {reviewText(locale, "clearFilters")}
              </button>
            ) : (
              <>
                <Link href="/error-logs" className={`button ${styles.actionBtn}`}>
                  {reviewText(locale, "openErrorLogs")}
                </Link>
                <Link href="/notes" className={styles.secondaryBtn}>
                  {reviewText(locale, "openNotes")}
                </Link>
              </>
            )}
            <button type="button" className={styles.secondaryBtn} onClick={() => requestReload(false)}>
              {reviewText(locale, "reloadQueue")}
            </button>
          </div>
        </section>
      ) : (
        <article
          key={`${cardKey(current.card)}:${current.localRetry ? "retry" : "main"}:${index}`}
          className={`${styles.card} ${current.localRetry ? styles.cardRetry : ""}`}
          aria-labelledby="review-card-title"
        >
          <div className={styles.cardMeta}>
            <div className={styles.badges}>
              <span className={styles.badge}>{reviewText(locale, SOURCE_LABELS[current.card.sourceType])}</span>
              {current.localRetry ? (
                <span className={`${styles.badge} ${styles.retryBadge}`}>
                  {reviewText(locale, "localRetryBadge")}
                </span>
              ) : (
                <span className={styles.badge}>{reviewText(locale, STATE_LABELS[current.card.state])}</span>
              )}
            </div>
            <span className={styles.progress}>
              {reviewText(locale, "cardProgress", { current: index + 1, total: queue.length })}
            </span>
          </div>

          <div className={styles.cardHeading}>
            <h2 id="review-card-title" ref={cardTitleRef} tabIndex={-1} className={styles.cardTitle}>
              {current.card.title}
            </h2>
            {current.card.contextTitle && current.card.contextTitle !== current.card.title && (
              <p className={styles.context}>
                {reviewText(locale, "contextPrefix")}: {current.card.contextTitle}
              </p>
            )}
          </div>

          <div className={styles.section}>
            <span className={styles.sectionLabel}>{reviewText(locale, "promptLabel")}</span>
            <div className={styles.markdownBox}>
              <Markdown source={current.card.prompt} />
            </div>
          </div>

          {!revealed ? (
            <div className={styles.flipArea}>
              <label htmlFor="review-your-answer" className={styles.sectionLabel}>
                {reviewText(locale, "yourAnswer")}
              </label>
              <textarea
                id="review-your-answer"
                className={styles.answerInput}
                rows={1}
                maxLength={500}
                autoComplete="off"
                aria-describedby="review-your-answer-hint"
                value={typed}
                onChange={(event) => setDraft({ card: draftKey, text: event.target.value })}
                onKeyDown={(event) => {
                  // Enter khi bộ gõ tiếng Việt, Trung, Nhật đang ghép chữ là để chọn chữ, không phải nộp.
                  if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
                  event.preventDefault();
                  revealCard();
                }}
              />
              <button type="button" className={`button ${styles.actionBtn}`} onClick={revealCard}>
                {reviewText(locale, "revealAnswer")}
              </button>
              <span id="review-your-answer-hint" className={styles.hint}>
                {reviewText(locale, "yourAnswerHint")}
              </span>
              <span className={`${styles.hint} ${styles.keyHint}`}>{reviewText(locale, "revealHint")}</span>
            </div>
          ) : (
            <div ref={answerRef} tabIndex={-1} className={styles.answerSection}>
              {typed.trim() && (
                <>
                  <span className={styles.sectionLabel}>{reviewText(locale, "yourAnswer")}</span>
                  <p className={styles.yourAnswer}>{typed.trim()}</p>
                </>
              )}
              <span className={styles.sectionLabel}>{reviewText(locale, "answerLabel")}</span>
              <div className={styles.markdownBox}>
                <Markdown source={current.card.answer} />
              </div>

              {current.localRetry ? (
                <div className={styles.retryActions}>
                  <button type="button" className={`button ${styles.actionBtn}`} onClick={finishRetryCard}>
                    {reviewText(locale, "retryDone")}
                  </button>
                  <span className={styles.hint}>{reviewText(locale, "retryDoneHint")}</span>
                </div>
              ) : (
                <>
                  <div className={styles.gradeIntro}>
                    <h3 id="review-grade-title">{reviewText(locale, "gradeTitle")}</h3>
                    <p className={styles.hint}>{reviewText(locale, "gradeBody")}</p>
                  </div>
                  <div className={styles.rateGrid} role="group" aria-labelledby="review-grade-title">
                    {RATING_CONFIG.map(({ rating, label, previewKey, className }) => (
                      <button
                        key={rating}
                        type="button"
                        disabled={submitting}
                        className={`${styles.rateBtn} ${className}`}
                        onClick={() => void submitGrade(rating)}
                      >
                        <span className={styles.rateLabel}>
                          <span className={styles.rateKey}>{rating}</span>
                          <span>{reviewText(locale, label)}</span>
                        </span>
                        <span className={styles.rateInterval}>
                          {submitting
                            ? reviewText(locale, "saving")
                            : formatReviewInterval(current.card.previewIntervals[previewKey], locale)}
                        </span>
                      </button>
                    ))}
                  </div>
                  {/* Nằm dưới hàng nút: hiện ở trên thì nút trôi xuống, bấm lại đúng chỗ cũ lại trúng mức "Quên". */}
                  {gradeError && (
                    <p ref={gradeErrorRef} role="alert" className={styles.errorText}>
                      {gradeError}
                    </p>
                  )}
                  <span className={`${styles.hint} ${styles.keyHint}`}>{reviewText(locale, "gradeHint")}</span>
                </>
              )}
            </div>
          )}
        </article>
      )}

      {/* Đặt số liệu và dải nhắc lỗi thiếu dưới thẻ để điện thoại 360px thấy ngay thẻ đầu tiên mà vẫn đúng thứ tự Tab. */}
      {stats && (
        <section className={styles.stats} aria-label={reviewText(locale, "statsLabel")}>
          <div className={styles.stat}>
            <span className={styles.statValue}>{stats.dueCount}</span>
            <span className={styles.statLabel}>{reviewText(locale, "statDue")}</span>
          </div>
          <div className={styles.stat}>
            <span className={styles.statValue}>{stats.newRemainingToday}</span>
            <span className={styles.statLabel}>{reviewText(locale, "statNewRemaining")}</span>
          </div>
          <div className={styles.stat}>
            <span className={styles.statValue}>{stats.reviewedTodayCount}</span>
            <span className={styles.statLabel}>{reviewText(locale, "statReviewedToday")}</span>
          </div>
        </section>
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
