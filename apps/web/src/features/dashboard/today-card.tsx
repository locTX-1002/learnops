"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { REVIEW_TURN_LIMIT } from "@/features/review/review-data";
import { detectBrowserTimeZone } from "@/features/study-day/browser-time-zone";
import {
  applyDailyGoal,
  buildTodayCars,
  DAILY_GOAL_OPTIONS,
  DEFAULT_DAILY_GOAL,
  parseTodayData,
  type DailyGoal,
  type TodayCar,
  type TodayData,
} from "./today-data";
import styles from "./today-card.module.css";

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; data: TodayData }
  | { kind: "error" };

export function TodayCard({
  refreshKey,
  hasRoadmaps,
  children,
}: {
  refreshKey: number;
  hasRoadmaps: boolean;
  /** Lời chào, đặt trên bảng giờ tàu. */
  children: ReactNode;
}) {
  const { t, locale } = usePreferences();
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [savingGoal, setSavingGoal] = useState(false);
  const [goalError, setGoalError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  /** Đã bấm một việc: tàu lao tới trong lúc trang mới đang mở, không giữ người học chờ thêm. */
  const [isLeaving, setLeaving] = useState(false);
  const localeRef = useRef(locale);

  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  useEffect(() => {
    const controller = new AbortController();
    const tz = detectBrowserTimeZone();
    void fetch(`/bff/api/today?tz=${encodeURIComponent(tz)}`, {
      headers: { "accept-language": localeRef.current },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          if (!controller.signal.aborted) setState({ kind: "error" });
          return;
        }
        const body: unknown = await response.json().catch(() => null);
        const parsed = parseTodayData(body);
        if (controller.signal.aborted) return;
        setState(parsed ? { kind: "ready", data: parsed } : { kind: "error" });
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ kind: "error" });
      });
    return () => controller.abort();
  }, [refreshKey, retryNonce]);

  const activeGoal: DailyGoal = state.kind === "ready" ? state.data.dailyGoal : DEFAULT_DAILY_GOAL;

  async function chooseGoal(nextGoal: DailyGoal) {
    if (state.kind !== "ready" || savingGoal || nextGoal === state.data.dailyGoal) return;
    const previous = state.data;
    setGoalError(false);
    setSavingGoal(true);
    setState({ kind: "ready", data: applyDailyGoal(previous, nextGoal) });
    try {
      const response = await fetch("/bff/api/me/preferences", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          "accept-language": localeRef.current,
        },
        body: JSON.stringify({ dailyGoal: nextGoal }),
      });
      if (!response.ok) {
        setState({ kind: "ready", data: previous });
        setGoalError(true);
      }
    } catch {
      setState({ kind: "ready", data: previous });
      setGoalError(true);
    } finally {
      setSavingGoal(false);
    }
  }

  function handleRetry() {
    setGoalError(false);
    setState({ kind: "loading" });
    setRetryNonce((current) => current + 1);
  }

  const cars: TodayCar[] = state.kind === "ready" ? buildTodayCars(state.data) : [];
  const progressText =
    state.kind !== "ready"
      ? t("today.loading")
      : state.data.progress.goalReached
        ? t("today.progressDone", {
            done: state.data.progress.completedCount,
            goal: state.data.dailyGoal,
          })
        : state.data.progress.completedCount > 0 || cars.length === 0
          ? t("today.progressSome", {
              done: state.data.progress.completedCount,
              goal: state.data.dailyGoal,
            })
          : t("today.progressZero", { goal: state.data.dailyGoal });

  // Việc nên làm trước là việc chưa xong đầu tiên; xong hết thì không việc nào được tô vàng.
  const lead = cars.find((car) => !car.doneToday);

  return (
    <section className={styles.station} data-leaving={isLeaving || undefined} aria-labelledby="today-card-title">
      <div className={styles.view} aria-hidden="true">
        <div className={styles.photo} />
      </div>
      <div className={styles.content}>
        {children}
        <div className={styles.board}>
          <div className={styles.head}>
            <div>
              <h2 id="today-card-title">{t("today.heading")}</h2>
              {state.kind !== "error" && (
                <p className={styles.statusText} role="status">
                  {progressText}
                </p>
              )}
            </div>
            <div className={styles.goalArea}>
              <span>{t("today.goalLabel")}</span>
              <div className={styles.goalGroup} role="group" aria-label={t("today.goalGroup")}>
                {DAILY_GOAL_OPTIONS.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={styles.goalBtn}
                    aria-pressed={activeGoal === option}
                    aria-label={t("today.goalOptionAria", { count: option })}
                    disabled={state.kind !== "ready" || savingGoal}
                    onClick={() => void chooseGoal(option)}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {goalError && (
            <p className={styles.goalError} role="status">
              {t("today.goalSaveError")}
            </p>
          )}

          {state.kind === "error" && (
            <div className={styles.message} role="status">
              <p>{t("today.errorText")}</p>
              <button type="button" className="button secondary" onClick={handleRetry}>
                {t("today.retry")}
              </button>
            </div>
          )}

          {state.kind === "ready" && cars.length === 0 && (
            <div className={styles.message}>
              <p>{t(hasRoadmaps ? "today.emptyTitle" : "today.emptyNoCourse")}</p>
              <Link href={hasRoadmaps ? "/notes" : "/roadmaps"} className="button">
                {t(hasRoadmaps ? "today.emptySuggestionNotes" : "today.emptySuggestionRoadmaps")}
              </Link>
            </div>
          )}

          {cars.length > 0 && (
            <ul className={styles.rows}>
              {cars.map((car) => {
                const title =
                  car.kind === "review"
                    ? t("today.carReviewTitle", { count: car.count ?? 0 })
                    : car.kind === "continue" && car.weekPosition !== undefined
                      ? t("today.carHomeworkTitle", { position: car.weekPosition })
                      : car.title ?? "";
                const subtitle =
                  car.kind === "old_error"
                    ? t("today.carOldErrorSub")
                    : car.kind === "review" && (car.count ?? 0) > REVIEW_TURN_LIMIT
                      ? t("today.carReviewTurn", { count: REVIEW_TURN_LIMIT })
                      : car.subtitle;
                return (
                  <li key={car.kind}>
                    <Link
                      href={car.href}
                      onNavigate={() => setLeaving(true)}
                      className={styles.row}
                      data-done={car.doneToday ? "true" : "false"}
                      data-lead={car === lead || undefined}
                    >
                      <span className={styles.kind}>{t(car.labelKey)}</span>
                      <span className={styles.what}>
                        <strong>{title}</strong>
                        {subtitle && <span>{subtitle}</span>}
                      </span>
                      <span className={styles.state}>
                        {t(
                          car.doneToday
                            ? car.kind === "old_error"
                              ? "today.carDone"
                              : "today.carMore"
                            : car === lead
                              ? "today.carStart"
                              : "today.carTodo",
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
