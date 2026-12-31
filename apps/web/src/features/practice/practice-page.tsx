"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useApiData } from "@/features/api/use-api-data";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { RoadmapSummary } from "@/features/roadmaps/roadmap-data";
import { emitReviewDueCount } from "@/features/shell/review-due-event";
import { detectBrowserTimeZone } from "@/features/study-day/browser-time-zone";
import { practicesFor, sampleOf, SUBJECT_LANG, subjectOf, SUBJECTS, type Subject } from "./practice-data";
import { practiceHint, practiceName, practiceText } from "./practice-texts";
import styles from "./practice.module.css";

export function PracticePage() {
  const { locale } = usePreferences();
  return (
    <div className={styles.page}>
      <h1>{practiceText(locale, "heading")}</h1>
      <DueCards />
      <PracticeList />
    </div>
  );
}

/** Thẻ đến hạn là việc nên làm trước nhất, nên chỉ chỗ này có nút vàng. */
function DueCards() {
  const { locale } = usePreferences();
  const { data, problem } = useApiData<{ dueCount: number }>(
    `review/due?limit=1&tz=${encodeURIComponent(detectBrowserTimeZone())}`,
  );
  const count = data?.dueCount ?? 0;

  useEffect(() => {
    if (data) emitReviewDueCount(data.dueCount);
  }, [data]);

  if (!data && !problem) return <div className={styles.dueLoading} aria-hidden="true" />;
  return (
    <section className={styles.due} aria-labelledby="due-title" data-empty={count === 0 || undefined}>
      <div className={styles.stack} aria-hidden="true">
        <i />
        <i />
        <b>{count > 99 ? "99+" : count || "✓"}</b>
      </div>
      <div className={styles.dueCopy}>
        {/* Không đọc được số thẻ thì chỉ mời mở trang ôn, không báo là đã hết. */}
        <h2 id="due-title">
          {problem ? practiceText(locale, "dueOpen") : practiceText(locale, count > 0 ? "dueCount" : "dueNone", count)}
        </h2>
        <p>{practiceText(locale, count > 0 || problem ? "dueHint" : "dueNoneHint")}</p>
      </div>
      <Link href="/review" className={count > 0 ? "button" : "button secondary"}>
        {practiceText(locale, count > 0 ? "dueStart" : "dueOpen")}
      </Link>
    </section>
  );
}

function PracticeList() {
  const { locale } = usePreferences();
  const { data, problem } = useApiData<{ items: RoadmapSummary[] }>("roadmaps");
  const [picked, setPicked] = useState<Subject | "all" | null>(null);
  const isReady = data !== null || problem !== null;
  // Danh sách đã xếp khóa mới học lên trước, nên khóa đang học đầu tiên là khóa người học quan tâm nhất.
  const course = data?.items.find((roadmap) => roadmap.status === "studying") ?? data?.items[0];
  const shown = picked ?? subjectOf(course?.templateId) ?? "all";
  const subject = shown === "all" ? null : shown;

  return (
    <section aria-labelledby="practice-list-title">
      <div className={styles.listHead}>
        <h2 id="practice-list-title">{practiceText(locale, "listHeading")}</h2>
        <div className={styles.filter} role="group" aria-label={practiceText(locale, "filterLabel")}>
          {[...SUBJECTS, "all" as const].map((key) => (
            <button key={key} type="button" aria-pressed={isReady && shown === key} onClick={() => setPicked(key)}>
              {practiceText(locale, key)}
            </button>
          ))}
        </div>
      </div>
      {isReady ? (
        <ul className={styles.list} key={shown}>
          {practicesFor(subject).map((entry) => {
            const sample = sampleOf(entry, subject);
            return (
              <li key={entry.id}>
                <Link href={entry.href} aria-labelledby={`practice-${entry.id}`} aria-describedby={`practice-${entry.id}-hint`}>
                  <span className={styles.sample} data-subject={sample.subject} lang={SUBJECT_LANG[sample.subject]} aria-hidden="true">
                    {sample.text}
                  </span>
                  <span className={styles.copy}>
                    <strong id={`practice-${entry.id}`}>{practiceName(locale, entry.id)}</strong>
                    <span id={`practice-${entry.id}-hint`}>{practiceHint(locale, entry.id)}</span>
                  </span>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M9 5l7 7-7 7" />
                  </svg>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className={styles.listLoading} role="status">
          <span className="visually-hidden">{practiceText(locale, "loading")}</span>
        </div>
      )}
    </section>
  );
}
