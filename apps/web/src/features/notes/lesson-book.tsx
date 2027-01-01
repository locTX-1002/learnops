"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { continueCourse, NotebookBlank } from "@/features/records/course-notebook";
import type { NotebookLesson } from "@/features/records/notebook-data";
import { notebookText } from "@/features/records/notebook-texts";
import styles from "@/features/records/notebook.module.css";
import type { RoadmapSummary } from "@/features/roadmaps/roadmap-data";

/** Quyển vở của khóa: trang trái là mục lục bài đã học, trang phải là ý chính app tự ghi của bài đang mở. */
export function LessonBook({
  lessons,
  course,
  itemId,
  isCreating,
  onWrite,
}: {
  lessons: NotebookLesson[];
  course: RoadmapSummary;
  /** Bài đang lọc ở địa chỉ trang, mở sẵn trang của bài đó. */
  itemId: string | null;
  isCreating: boolean;
  onWrite: (itemId: string) => void;
}) {
  const { locale, t } = usePreferences();
  const text = (key: Parameters<typeof notebookText>[1], n?: number) => notebookText(locale, key, n);
  const [picked, setPicked] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const openId = (lessons.find((lesson) => lesson.itemId === (picked ?? itemId)) ?? lessons[0])?.itemId;

  // Chỉ cuộn trong mục lục để thấy bài đang mở, không kéo cả trang theo.
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>("[aria-current]");
    if (!row || !list.current) return;
    const [box, at] = [list.current.getBoundingClientRect(), row.getBoundingClientRect()];
    if (at.top < box.top || at.bottom > box.bottom) list.current.scrollTop += at.top - box.top - box.height / 2;
  }, [openId]);

  if (lessons.length === 0) {
    const { href, label } = continueCourse(course);
    return <NotebookBlank text={text("noLesson")} href={href} action={text(label)} />;
  }

  // API xếp bài xong gần nhất lên đầu; mục lục đọc xuôi theo tuần như sách.
  const inOrder = lessons.toReversed().toSorted((a, b) => a.weekPosition - b.weekPosition);
  const open = lessons.find((lesson) => lesson.itemId === openId)!;
  const place = inOrder.indexOf(open);
  const [before, after] = [inOrder[place - 1], inOrder[place + 1]];

  return (
    <div className={styles.book}>
      <nav className={styles.index} aria-label={text("lessons")}>
        <h2>{text("lessons")}</h2>
        <ul ref={list}>
          {inOrder.map((lesson, i) => (
            <li key={lesson.itemId}>
              {lesson.weekPosition !== inOrder[i - 1]?.weekPosition && <p>{text("week", lesson.weekPosition)}</p>}
              <button type="button" aria-current={lesson === open ? "page" : undefined} onClick={() => setPicked(lesson.itemId)}>
                {lesson.title}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <label className={styles.pick}>
        <span>{text("pickLesson")}</span>
        <select value={open.itemId} onChange={(event) => setPicked(event.target.value)}>
          {inOrder.map((lesson) => (
            <option key={lesson.itemId} value={lesson.itemId}>
              {text("week", lesson.weekPosition)}: {lesson.title}
            </option>
          ))}
        </select>
      </label>

      <article className={styles.sheet} key={open.itemId} aria-labelledby="sheet-title">
        <h2 id="sheet-title">{open.title}</h2>
        {open.intro && <p className={styles.lead}>{open.intro}</p>}
        {open.pitfalls.length > 0 && (
          <>
            <h3>{text("pitfalls")}</h3>
            <ul className={styles.pitfalls}>
              {open.pitfalls.map(({ lead, detail }) => (
                <li key={lead}>
                  <mark>{lead}</mark>
                  {detail && <p>{detail}</p>}
                </li>
              ))}
            </ul>
          </>
        )}
        {!open.intro && open.pitfalls.length === 0 && <p>{text("noRecap")}</p>}
        {open.notes.length > 0 && (
          <>
            <h3>{text("yourNotes")}</h3>
            <ul className={styles.added}>
              {open.notes.map((note) => (
                <li key={note.id}>
                  <Link href={`/notes/${note.id}`}>{note.displayTitle || t("notes.blank")}</Link>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className={styles.sheetFoot}>
          <button type="button" className="button" aria-disabled={isCreating} onClick={() => onWrite(open.itemId)}>
            {text("write")}
          </button>
          <Link className="text-link" href={`/items/${open.itemId}`}>
            {text("openLesson")}
          </Link>
          <span className={styles.turn}>
            {([["previous", before], ["next", after]] as const).map(([key, lesson]) => (
              <button
                key={key}
                type="button"
                data-turn={key}
                aria-label={text(key)}
                aria-disabled={!lesson}
                onClick={() => lesson && setPicked(lesson.itemId)}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M9 5l7 7-7 7" />
                </svg>
              </button>
            ))}
          </span>
        </div>
      </article>
    </div>
  );
}
