"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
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
}: {
  refreshKey: number;
  hasRoadmaps: boolean;
}) {
  const { t, locale } = usePreferences();
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [savingGoal, setSavingGoal] = useState(false);
  const [goalError, setGoalError] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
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

  return (
    <section className={styles.card} aria-labelledby="today-card-title">
      <div className={styles.head}>
        <div className={styles.titleGroup}>
          <div className={styles.titleRow}>
            <h2 id="today-card-title" className={styles.title}>
              {t("today.heading")}
            </h2>
          </div>
          {state.kind !== "error" && (
            <p className={styles.statusText} role="status">
              {progressText}
            </p>
          )}
        </div>
        <div className={styles.goalArea}>
          <span className={styles.goalLabel}>{t("today.goalLabel")}</span>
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

      <div className={styles.body}>
        {state.kind === "loading" && (
          <div className={styles.skeletonRow} aria-hidden="true">
            <div className={styles.skeletonCar} />
            <div className={styles.skeletonCar} />
            <div className={styles.skeletonCar} />
          </div>
        )}

        {state.kind === "error" && (
          <div className={styles.errorState} role="status">
            <p className={styles.errorText}>{t("today.errorText")}</p>
            <button type="button" className={styles.retryBtn} onClick={handleRetry}>
              {t("today.retry")}
            </button>
          </div>
        )}

        {state.kind === "ready" && cars.length === 0 && (
          <div className={styles.emptyState}>
            <p className={styles.emptyText}>{t(hasRoadmaps ? "today.emptyTitle" : "today.emptyNoCourse")}</p>
            <Link href={hasRoadmaps ? "/notes" : "/roadmaps"} className={styles.emptyLink}>
              {t(hasRoadmaps ? "today.emptySuggestionNotes" : "today.emptySuggestionRoadmaps")}
            </Link>
          </div>
        )}

        {state.kind === "ready" && cars.length > 0 && (
          <div className={styles.track}>
            <ul className={styles.train}>
              {cars.map((car) => {
                const title =
                  car.kind === "review"
                    ? t("today.carReviewTitle", { count: car.count ?? 0 })
                    : car.kind === "continue" && car.weekPosition !== undefined
                      ? t("today.carHomeworkTitle", { position: car.weekPosition })
                      : car.title ?? "";
                const subtitle =
                  car.kind === "old_error" ? t("today.carOldErrorSub") : car.subtitle;
                return (
                  <li key={car.kind} className={styles.carItem}>
                    <Link
                      href={car.href}
                      className={styles.carLink}
                      data-done={car.doneToday ? "true" : "false"}
                    >
                      <span className={styles.carTop}>
                        <span className={styles.carKind}>{t(car.labelKey)}</span>
                        <span className={styles.windows} aria-hidden="true">
                          <span className={styles.window} />
                          <span className={styles.window} />
                        </span>
                      </span>
                      <span className={styles.carTitle}>{title}</span>
                      <span className={styles.carMeta}>
                        {subtitle ? <span className={styles.carSub}>{subtitle}</span> : <span />}
                        <span className={styles.carState}>
                          {t(!car.doneToday ? "today.carTodo" : car.kind === "old_error" ? "today.carDone" : "today.carMore")}
                        </span>
                      </span>
                      <span className={styles.wheels} aria-hidden="true">
                        <span className={styles.wheel} />
                        <span className={styles.wheel} />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
