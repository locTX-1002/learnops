"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { CopilotDrawer } from "@/features/ai/copilot-drawer";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { SlipKind } from "./in-lesson-types";
import type { LessonPlace } from "./use-lesson-place";

export const LESSON_STATUSES = [
  ["todo", "item.todo"],
  ["in_progress", "item.inProgress"],
  ["done", "item.done"],
] as const;

export function finishLabel(isDone: boolean, locked: boolean, { next, homeworkId }: LessonPlace) {
  if (homeworkId && !locked) return isDone ? "homework.doNow" : "item.finishHomework";
  if (!next) return "item.finishLast";
  return isDone || locked ? "item.next" : "item.finishNext";
}

export function LectureEnd({ onReach }: { onReach: () => void }) {
  const markRef = useRef<HTMLSpanElement>(null);
  const onReachRef = useRef(onReach);
  useEffect(() => {
    onReachRef.current = onReach;
  });
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && onReachRef.current(), {
      rootMargin: "100000px 0px 0px 0px",
    });
    observer.observe(markRef.current!);
    return () => observer.disconnect();
  }, []);
  return <span ref={markRef} aria-hidden="true" />;
}

/** API trả tối đa từng này ghi chú và lỗi, mới nhất trước. */
const LIST_LIMIT = 20;
const countOf = ({ length }: { length: number }) => (length >= LIST_LIMIT ? `${LIST_LIMIT}+` : length);

export function ItemMineSection({
  itemId,
  itemTitle,
  descriptionMd,
  notes,
  errorLogs,
  onOpenSlip,
}: {
  itemId: string;
  itemTitle: string;
  descriptionMd: string;
  notes: readonly { id: string; displayTitle: string }[];
  errorLogs: readonly { id: string; symptom: string }[];
  onOpenSlip: (kind: SlipKind, trigger: HTMLButtonElement) => void;
}) {
  const { t } = usePreferences();
  return (
    <section aria-labelledby="mine-title">
      <h2 id="mine-title">{t("item.mine")}</h2>
      <div className="lesson-actions">
        <button type="button" onClick={(event) => onOpenSlip("note", event.currentTarget)}>
          {t("notes.add")}
        </button>
        <button type="button" onClick={(event) => onOpenSlip("error", event.currentTarget)}>
          {t("errorLogs.add")}
        </button>
        <CopilotDrawer mode="explain" contextText={`${itemTitle}\n\n${descriptionMd}`} />
      </div>
      {notes.length + errorLogs.length > 0 && (
        <details className="lesson-mine">
          <summary>
            {[
              notes.length > 0 && t("dashboard.notes", { count: countOf(notes) }),
              errorLogs.length > 0 && t("dashboard.errors", { count: countOf(errorLogs) }),
            ]
              .filter(Boolean)
              .join(", ")}
          </summary>
          {notes.length > 0 && (
            <>
              <h3>{t("item.notes")}</h3>
              <ul className="linked">
                {notes.map((note) => (
                  <li key={note.id}>
                    <Link href={`/notes/${note.id}`}>{note.displayTitle || t("notes.blank")}</Link>
                  </li>
                ))}
              </ul>
              {notes.length >= LIST_LIMIT && <Link href={`/notes?itemId=${itemId}`}>{t("item.allNotes")}</Link>}
            </>
          )}
          {errorLogs.length > 0 && (
            <>
              <h3>{t("item.errors")}</h3>
              <ul className="linked">
                {errorLogs.map((log) => (
                  <li key={log.id}>
                    <Link href={`/error-logs/${log.id}`}>{log.symptom}</Link>
                  </li>
                ))}
              </ul>
              {errorLogs.length >= LIST_LIMIT && <Link href={`/error-logs?itemId=${itemId}`}>{t("item.allErrors")}</Link>}
            </>
          )}
        </details>
      )}
    </section>
  );
}
