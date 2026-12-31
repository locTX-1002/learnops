"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { StudyActivity } from "@/features/dashboard/dashboard-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { detectBrowserTimeZone } from "@/features/study-day/browser-time-zone";
import { StudyHeatmap } from "@/features/study/study-heatmap";
import styles from "./activity-heatmap.module.css";
import {
  ACTIVITY_DAYS,
  formatActivityCellLabel,
  formatActivityDate,
  groupActivityIntoWeeks,
  parseActivityData,
  type ActivityCell,
  type ActivityData,
} from "./activity-utils";

type LoadState =
  | { kind: "loading" }
  | { kind: "ready"; data: ActivityData }
  | { kind: "error"; status: number };

const DAY_LABELS_VI = ["T2", "", "T4", "", "T6", "", "CN"] as const;
const DAY_LABELS_EN = ["Mon", "", "Wed", "", "Fri", "", "Sun"] as const;

export function ActivityHeatmap({
  refreshKey = 0,
  legacyActivity = null,
}: {
  refreshKey?: number;
  /** Optional real server payload from /bff/api/dashboard used only when the new 90-day route returns 404 or is unavailable during rollout. */
  legacyActivity?: StudyActivity | null;
}) {
  const { t, locale } = usePreferences();
  const headingId = useId();
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  const [retryNonce, setRetryNonce] = useState(0);
  const [activeDate, setActiveDate] = useState<string | null>(null);
  const localeRef = useRef(locale);

  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  useEffect(() => {
    const controller = new AbortController();
    const tz = detectBrowserTimeZone();
    void fetch(`/bff/api/dashboard/activity?days=${ACTIVITY_DAYS}&tz=${encodeURIComponent(tz)}`, {
      headers: { "accept-language": localeRef.current },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (controller.signal.aborted) return;
        if (!response.ok) {
          setState({ kind: "error", status: response.status });
          return;
        }
        const body: unknown = await response.json().catch(() => null);
        const parsed = parseActivityData(body);
        if (controller.signal.aborted) return;
        if (parsed) {
          setState({ kind: "ready", data: parsed });
        } else {
          setState({ kind: "error", status: 500 });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setState({ kind: "error", status: 0 });
        }
      });
    return () => controller.abort();
  }, [refreshKey, retryNonce]);

  const weeks = useMemo(
    () => (state.kind === "ready" ? groupActivityIntoWeeks(state.data.days, locale) : []),
    [state, locale],
  );

  const selectedCell: ActivityCell | null = useMemo(() => {
    if (state.kind !== "ready" || !activeDate) return null;
    for (const week of weeks) {
      const hit = week.cells.find((cell) => !cell.isPadding && cell.date === activeDate);
      if (hit) return hit;
    }
    return null;
  }, [state, weeks, activeDate]);

  // If the new 90-day endpoint is not mounted yet on this server, keep showing the real server-provided 84-day heatmap instead of dropping data.
  if (state.kind === "error" && legacyActivity) {
    return <StudyHeatmap activity={legacyActivity} />;
  }

  const dayLabels = locale === "en" ? DAY_LABELS_EN : DAY_LABELS_VI;

  return (
    <section className={styles.card} aria-labelledby={headingId}>
      <div className={styles.head}>
        <h2 id={headingId}>{t("activity.heading")}</h2>
        {state.kind === "ready" && (
          <span className={styles.rangeLabel}>
            {t("activity.range", {
              start: formatActivityDate(state.data.startDate, locale),
              end: formatActivityDate(state.data.endDate, locale),
            })}
          </span>
        )}
      </div>

      {state.kind === "loading" && (
        <div className={styles.loading} role="status">
          <span className="visually-hidden">{t("activity.loading")}</span>
          <div className={styles.skeletonBar} aria-hidden="true" />
          <div className={styles.skeletonGrid} aria-hidden="true" />
        </div>
      )}

      {state.kind === "error" && (
        <div className={styles.errorBox} role="status">
          <p>{t("activity.error")}</p>
          <button
            type="button"
            className={styles.retryBtn}
            onClick={() => {
              setState({ kind: "loading" });
              setRetryNonce((current) => current + 1);
            }}
          >
            {t("activity.retry")}
          </button>
        </div>
      )}

      {state.kind === "ready" && (
        <>
          <dl className={styles.metrics}>
            <div className={styles.metric}>
              <dt>{t("activity.currentStreak")}</dt>
              <dd>
                {state.data.currentStreak}
                <span className={styles.metricUnit}>{t("activity.daysUnit")}</span>
              </dd>
            </div>
            <div className={styles.metric}>
              <dt>{t("activity.longestStreak")}</dt>
              <dd>
                {state.data.longestStreak}
                <span className={styles.metricUnit}>{t("activity.daysUnit")}</span>
              </dd>
            </div>
            <div className={styles.metric}>
              <dt>{t("activity.activeDays")}</dt>
              <dd>
                {state.data.activeDays}
                <span className={styles.metricUnit}>{t("activity.daysUnit")}</span>
              </dd>
            </div>
            <div className={styles.metric}>
              <dt>{t("activity.totalActions")}</dt>
              <dd>
                {state.data.totalActions}
                <span className={styles.metricUnit}>{t("activity.actionsUnit")}</span>
              </dd>
            </div>
          </dl>

          {weeks.length === 0 ? (
            <p className={styles.readout}>{t("activity.empty")}</p>
          ) : (
            <>
              <div className={styles.scrollFrame}>
                <div className={styles.calendar}>
                  <div className={styles.monthRow} aria-hidden="true">
                    {weeks.map((week) => (
                      <span key={`m-${week.key}`} className={styles.monthLabel}>
                        {week.monthLabel}
                      </span>
                    ))}
                  </div>
                  <div className={styles.gridRow}>
                    <div className={styles.dayLabels} aria-hidden="true">
                      {dayLabels.map((label, index) => (
                        <span key={index}>{label}</span>
                      ))}
                    </div>
                    <div
                      className={styles.weeks}
                      role="group"
                      aria-label={t("activity.gridLabel", {
                        days: state.data.days.length,
                        active: state.data.activeDays,
                        streak: state.data.currentStreak,
                      })}
                    >
                      {weeks.map((week) => (
                        <div key={week.key} className={styles.weekCol}>
                          {week.cells.map((cell) =>
                            cell.isPadding ? (
                              <span key={cell.date} className={styles.paddingCell} aria-hidden="true" />
                            ) : (
                              <button
                                key={cell.date}
                                type="button"
                                className={styles.cell}
                                data-level={cell.level}
                                data-date={cell.date}
                                data-active={activeDate === cell.date ? "true" : undefined}
                                aria-label={formatActivityCellLabel(cell, locale)}
                                onMouseEnter={() => setActiveDate(cell.date)}
                                onFocus={() => setActiveDate(cell.date)}
                                onClick={() => setActiveDate(cell.date)}
                              />
                            ),
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className={styles.footer}>
                <p className={styles.readout} aria-live="polite">
                  {selectedCell ? (
                    <span className={styles.readoutStrong}>{formatActivityCellLabel(selectedCell, locale)}</span>
                  ) : (
                    t("activity.hint")
                  )}
                </p>
                <div className={styles.legend} aria-hidden="true">
                  <span className={styles.legendText}>{t("activity.less")}</span>
                  {([0, 1, 2, 3, 4] as const).map((level) => (
                    <i key={level} className={styles.legendCell} data-level={level} />
                  ))}
                  <span className={styles.legendText}>{t("activity.more")}</span>
                </div>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
