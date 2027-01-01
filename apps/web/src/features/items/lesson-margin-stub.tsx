"use client";

import Link from "next/link";
import { useState } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { LessonRecord } from "./in-lesson-types";
import styles from "./lesson-notes.module.css";

export function PaperclipIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
    </svg>
  );
}

export function CloseIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function recordHref(record: LessonRecord): string {
  return record.kind === "error" ? `/error-logs/${record.id}` : `/notes/${record.id}`;
}

export function MarginClipButton({
  blockId,
  onOpenClip,
}: {
  blockId: string;
  onOpenClip: (blockId: string, trigger: HTMLButtonElement) => void;
}) {
  const { t } = usePreferences();
  return (
    <button
      type="button"
      className={styles.clipBtn}
      data-clip-block={blockId}
      aria-label={t("inLesson.clipBlock")}
      onClick={(event) => onOpenClip(blockId, event.currentTarget)}
    >
      <PaperclipIcon />
      <span>{t("inLesson.clipShort")}</span>
    </button>
  );
}

export function MarginStubList({ records }: { records: readonly LessonRecord[] }) {
  const { t } = usePreferences();
  const [expanded, setExpanded] = useState(false);
  if (records.length === 0) return null;

  if (records.length === 1) {
    const rec = records[0]!;
    return <FoldedStubCard record={rec} />;
  }

  if (!expanded) {
    const hasError = records.some((r) => r.kind === "error");
    const first = records[0]!;
    return (
      <button
        type="button"
        className={`${styles.foldedStub} ${styles.stubStackBtn} ${hasError ? `${styles.foldedStubError} ${styles.stubStackBtnError}` : ""}`}
        aria-expanded="false"
        onClick={() => setExpanded(true)}
      >
        <span className={styles.stubKind}>{t(hasError ? "inLesson.stackMixed" : "inLesson.stackCount", { count: records.length })}</span>
        <span className={styles.stubTitle}>{first.title}</span>
      </button>
    );
  }

  return (
    <div className={styles.stubList}>
      {records.map((rec) => (
        <FoldedStubCard key={`${rec.kind}:${rec.id}`} record={rec} />
      ))}
      <button type="button" className={styles.stackCollapse} aria-expanded="true" onClick={() => setExpanded(false)}>
        {t("inLesson.stackCollapse")}
      </button>
    </div>
  );
}

export function FoldedStubCard({ record }: { record: LessonRecord }) {
  const { t } = usePreferences();
  const isError = record.kind === "error";
  const kindLabel = t(isError ? "inLesson.kindError" : "inLesson.kindNote");
  return (
    <Link
      href={recordHref(record)}
      className={`${styles.foldedStub} ${isError ? styles.foldedStubError : ""}`}
    >
      <span className={styles.stubKind}>{kindLabel}</span>
      <span className={styles.stubTitle}>{record.title}</span>
      {record.preview && record.preview !== record.title && <span className={styles.stubPreview}>{record.preview}</span>}
    </Link>
  );
}
