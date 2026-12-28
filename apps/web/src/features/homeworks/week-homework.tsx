"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import type { WeekHomework } from "./homework-data";

/** Dòng bài tập nằm cuối danh sách bài của tuần. */
export function WeekHomeworkRow({ homework }: { homework: WeekHomework }) {
  const { t } = usePreferences();
  return (
    <p className="week-homework" data-submitted={homework.isSubmitted}>
      <Link href={`/homeworks/${homework.id}`}>{t("homework.title")}</Link>
      <span>{t(homework.isSubmitted ? "homework.submitted" : "homework.notSubmitted")}</span>
    </p>
  );
}

/** Vì sao chưa tích xong được, và phải làm gì (BR-51). */
export function LockedNotice({ id, homeworkId, position }: { id?: string; homeworkId: string; position?: number }) {
  const { t } = usePreferences();
  return (
    <p className="locked-notice" id={id}>
      {position === undefined ? t("homework.locked") : t("homework.lockedBy", { position })}{" "}
      <Link href={`/homeworks/${homeworkId}`}>{t("homework.openWaiting")}</Link>
    </p>
  );
}
