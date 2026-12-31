"use client";

import Link from "next/link";
import { usePreferences } from "@/features/preferences/preferences-provider";
import styles from "./train-depot.module.css";

export function DepotPreviewBadge({
  count,
  completedCount,
  colorIndices,
}: {
  count: number;
  completedCount: number;
  colorIndices: readonly number[];
}) {
  const { t } = usePreferences();
  if (count <= 0) return null;
  const shown = colorIndices.slice(0, 6);

  return (
    <Link href="/profile#train-depot" className={styles.preview}>
      <div className={styles.previewText}>
        <span className={styles.previewTitle}>{t("depot.previewTitle")}</span>
        <span className={styles.previewSub}>
          {t("depot.summary", { total: count, completed: completedCount })}
        </span>
      </div>
      <span className={styles.previewDots} aria-hidden="true">
        {shown.map((color, idx) => (
          <span key={idx} className={styles.previewDot} data-color={color % 6} />
        ))}
      </span>
    </Link>
  );
}
