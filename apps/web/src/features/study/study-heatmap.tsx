"use client";

import type { StudyActivity } from "@/features/dashboard/dashboard-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { buildHeatmapCells } from "./study-activity";
import styles from "./study-heatmap.module.css";
import { formatHeatmapSummary, studyText } from "./study-texts";

export function StudyHeatmap({ activity }: { activity: StudyActivity }) {
  const { locale } = usePreferences();
  const cells = buildHeatmapCells(activity.days);
  const summary = formatHeatmapSummary(locale, activity);

  return (
    <section className={styles.card} aria-labelledby="study-heatmap-title">
      <div className={styles.head}>
        <h2 id="study-heatmap-title">{studyText(locale, "heatmapTitle")}</h2>
      </div>
      <div className={styles.body}>
        <div className={styles.stats}>
          <div className={styles.stat}>
            <span className={styles.statValue}>
              {activity.currentStreakDays} {studyText(locale, "daysUnit")}
            </span>
            <span className={styles.statLabel}>{studyText(locale, "streakLabel")}</span>
          </div>
          <div className={styles.stat}>
            <span className={styles.statValue}>
              {activity.longestStreakDays} {studyText(locale, "daysUnit")}
            </span>
            <span className={styles.statLabel}>{studyText(locale, "longestLabel")}</span>
          </div>
          <div className={styles.stat}>
            <span className={styles.statValue}>
              {activity.activeDaysLast84Days} {studyText(locale, "daysUnit")}
            </span>
            <span className={styles.statLabel}>{studyText(locale, "activeDaysLabel")}</span>
          </div>
          <div className={styles.stat}>
            <span className={styles.statValue}>
              {activity.actionsLast7Days} {studyText(locale, "actionsUnit")}
            </span>
            <span className={styles.statLabel}>{studyText(locale, "recentLabel")}</span>
          </div>
        </div>
        <div className={styles.gridWrap}>
          <div className={styles.grid} role="img" aria-label={summary}>
            {cells.map((cell) => (
              <span
                key={cell.date}
                className={styles.cell}
                data-level={cell.level}
                title={`${cell.date}: ${cell.count}`}
                aria-hidden="true"
              />
            ))}
          </div>
          <div className={styles.legend} aria-hidden="true">
            <span>{studyText(locale, "less")}</span>
            {([0, 1, 2, 3, 4] as const).map((level) => (
              <i key={level} className={styles.cell} data-level={level} />
            ))}
            <span>{studyText(locale, "more")}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
