"use client";

import Link from "next/link";
import { useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { NotebookBlank } from "@/features/records/course-notebook";
import type { NotebookMistake } from "@/features/records/notebook-data";
import { notebookText } from "@/features/records/notebook-texts";
import styles from "@/features/records/notebook.module.css";
import { studyHref } from "@/features/roadmaps/course-data";
import type { RoadmapSummary } from "@/features/roadmaps/roadmap-data";

const SHOWN_FIRST = 10;

/** Câu hỏi của bài học có thể chứa dấu markdown, ở đây chỉ cần đọc như câu thường. */
const plain = (markdown: string) => markdown.replace(/`|\*\*/g, "");

/** Bài kiểm tra đã chữa: câu từng sai bên trái, đáp án đúng bên phải. */
export function MistakeSheet({ mistakes, course }: { mistakes: NotebookMistake[]; course: RoadmapSummary }) {
  const { locale } = usePreferences();
  const text = (key: Parameters<typeof notebookText>[1], n?: number) => notebookText(locale, key, n);
  const [isExpanded, setIsExpanded] = useState(false);

  if (mistakes.length === 0) {
    return <NotebookBlank text={text("noMistake")} href={studyHref(course)} action={text("playNow")} />;
  }
  const weak = mistakes.filter((mistake) => !mistake.isRemembered);
  const remembered = mistakes.filter((mistake) => mistake.isRemembered);

  return (
    <div className={styles.test}>
      <section aria-labelledby="weak-title">
        <div className={styles.testHead}>
          <h2 id="weak-title">{text("weak", weak.length)}</h2>
          {weak.length > 0 && (
            <Link className="button" href={`/review?roadmapId=${course.id}`}>
              {text("review")}
            </Link>
          )}
        </div>
        {weak.length === 0 && <p>{text("allRemembered")}</p>}
        <MistakeRows mistakes={isExpanded ? weak : weak.slice(0, SHOWN_FIRST)} />
        {!isExpanded && weak.length > SHOWN_FIRST && (
          <button type="button" className="text-link" onClick={() => setIsExpanded(true)}>
            {text("showAll", weak.length)}
          </button>
        )}
      </section>
      {remembered.length > 0 && (
        <details className={styles.remembered}>
          <summary>{text("remembered", remembered.length)}</summary>
          <MistakeRows mistakes={remembered} />
        </details>
      )}
    </div>
  );
}

function MistakeRows({ mistakes }: { mistakes: NotebookMistake[] }) {
  const { locale } = usePreferences();
  if (mistakes.length === 0) return null;
  return (
    <ul className={styles.rows}>
      {mistakes.map((mistake) => (
        <li key={`${mistake.sourceType}:${mistake.itemId}:${mistake.prompt}`}>
          <div>
            <p className={styles.prompt}>{plain(mistake.prompt)}</p>
            {mistake.contextTitle &&
              (mistake.itemId ? (
                <Link href={`/items/${mistake.itemId}`}>{mistake.contextTitle}</Link>
              ) : (
                <span>{mistake.contextTitle}</span>
              ))}
          </div>
          <p className={styles.answer}>
            <b>{notebookText(locale, "answer")}</b>{" "}
            {plain(mistake.answer)}
          </p>
        </li>
      ))}
    </ul>
  );
}
